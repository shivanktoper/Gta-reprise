import * as THREE from 'three';

const SAVE_VERSION = 1;
const SAVE_KEY_PREFIX = 'ocean_drive_save_v1_';
const SETTINGS_KEY = 'ocean_drive_settings_v1';

export const SAVE_SLOTS = ['autosave', 'slot1', 'slot2', 'slot3'];

export const DEFAULT_SETTINGS = {
  volumes: {
    master: 0.85,
    sfx: 0.9,
    ambience: 0.72,
    radio: 0.65,
    voice: 0.9,
  },
  quality: 'high',
  cameraSensitivity: 1.0,
};

function normalizeSlotId(slotId) {
  if (slotId === 0 || slotId === '0') return 'slot1';
  if (slotId === 1 || slotId === '1') return 'slot2';
  if (slotId === 2 || slotId === '2') return 'slot3';
  if (typeof slotId === 'string' && SAVE_SLOTS.includes(slotId)) return slotId;
  return null;
}

function normalizeVolumeValue(v, fallback = 0.8) {
  let num = Number(v);
  if (!Number.isFinite(num)) return fallback;
  if (num > 1) num = num / 100;
  return THREE.MathUtils.clamp(num, 0, 1);
}

function safeReadStorage(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function safeRemoveStorage(key) {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function serializeMapOrObj(src) {
  if (!src) return {};
  if (src instanceof Map) {
    const out = {};
    for (const [k, v] of src.entries()) out[k] = v;
    return out;
  }
  if (typeof src === 'object') {
    return { ...src };
  }
  return {};
}

function extractUnlockedWeapons(combat) {
  if (!combat) return [];
  if (combat.unlocked instanceof Set) {
    return Array.from(combat.unlocked);
  }
  if (Array.isArray(combat.unlocked)) {
    return [...combat.unlocked];
  }
  if (combat.unlocked && typeof combat.unlocked === 'object') {
    return Object.keys(combat.unlocked)
      .filter((k) => Boolean(combat.unlocked[k]))
      .map((k) => {
        const n = Number(k);
        return Number.isFinite(n) && String(n) === k ? n : k;
      });
  }
  if (combat.unlockedWeapons instanceof Set) {
    return Array.from(combat.unlockedWeapons);
  }
  if (Array.isArray(combat.unlockedWeapons)) {
    return [...combat.unlockedWeapons];
  }
  if (combat.weapons && typeof combat.weapons === 'object') {
    return Object.keys(combat.weapons).filter((w) => combat.weapons[w]?.unlocked);
  }
  return [];
}

/**
 * 3-Slot Manual Save/Load + Autosave & Persistent Settings Manager:
 * - Supports both 0..2 numeric/string indices and 'autosave' | 'slot1' | 'slot2' | 'slot3'
 * - Persists wallet, owned properties, customized vehicles, wardrobe, unlocked weapons,
 *   50-mission progress, medals, moral choices, world time/weather, and protagonist positions.
 */
export class SaveSystem {
  constructor() {
    this._autosaveCooldown = 90;
  }

  normalizeSlotId(slotId) {
    return normalizeSlotId(slotId);
  }

  getSlotKey(slotId) {
    const canonical = normalizeSlotId(slotId);
    return canonical ? `${SAVE_KEY_PREFIX}${canonical}` : null;
  }

  loadSettings() {
    const stored = safeReadStorage(SETTINGS_KEY);
    if (!stored || typeof stored !== 'object') {
      return {
        ...DEFAULT_SETTINGS,
        volumes: { ...DEFAULT_SETTINGS.volumes },
      };
    }
    const cleanVols = {};
    for (const [k, defVal] of Object.entries(DEFAULT_SETTINGS.volumes)) {
      cleanVols[k] = normalizeVolumeValue(stored.volumes?.[k], defVal);
    }
    const rawSens = stored.cameraSensitivity ?? stored.cameraSens ?? 1.0;
    return {
      volumes: cleanVols,
      quality: ['high', 'medium', 'low'].includes(stored.quality) ? stored.quality : 'high',
      cameraSensitivity: THREE.MathUtils.clamp(Number(rawSens) || 1.0, 0.3, 2.5),
    };
  }

  saveSettings(settings) {
    const cleanVols = {};
    for (const [k, defVal] of Object.entries(DEFAULT_SETTINGS.volumes)) {
      cleanVols[k] = normalizeVolumeValue(settings?.volumes?.[k], defVal);
    }
    const rawSens = settings?.cameraSensitivity ?? settings?.cameraSens ?? 1.0;
    const clean = {
      volumes: cleanVols,
      quality: ['high', 'medium', 'low'].includes(settings?.quality) ? settings.quality : 'high',
      cameraSensitivity: THREE.MathUtils.clamp(Number(rawSens) || 1.0, 0.3, 2.5),
    };
    safeWriteStorage(SETTINGS_KEY, clean);
    return clean;
  }

  gatherGameState(game, slotId = 'slot1') {
    if (!game) return null;
    const canonicalSlot = normalizeSlotId(slotId) || 'slot1';
    const active = game.player?.getActive?.();
    const allChars = game.player?.getAll?.() || [];
    const positions = {};
    const yaws = {};
    for (const ch of allChars) {
      if (!ch?.key) continue;
      positions[ch.key] = {
        x: +ch.pivot.position.x.toFixed(3),
        y: +ch.pivot.position.y.toFixed(3),
        z: +ch.pivot.position.z.toFixed(3),
      };
      yaws[ch.key] = +(ch.yaw || 0).toFixed(4);
    }

    const carPos = game.vehicle?.getPosition?.() || new THREE.Vector3();
    const carYaw = game.vehicle?.getYaw?.() || 0;

    const completedSet = game.missions?.completed;
    const completedIds = completedSet ? Array.from(completedSet) : [];
    const medals = serializeMapOrObj(game.missions?.medals || game.missions?.missionMedals);
    const moralChoices = serializeMapOrObj(
      game.cutscene?.exportChoices?.() ||
        game.missions?.moralChoices ||
        game.missions?.choices ||
        game.cutscene?.choices
    );

    const activePos = active?.pivot?.position || carPos;
    const regionName = game._getRegionAt
      ? game._getRegionAt(activePos.x, activePos.z)
      : 'OCEAN DRIVE';

    const ownershipExport = game.ownership?.exportState?.() || null;

    const now = new Date();
    return {
      version: SAVE_VERSION,
      slotId: canonicalSlot,
      timestamp: now.getTime(),
      formattedDate: now.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      region: regionName,
      playTimeSeconds: Math.round(game.elapsed || 0),
      wallet: {
        credits: Math.round(game.credits ?? 2500),
      },
      player: {
        activeCharacter: active?.key || 'male',
        activeName: active?.displayName || 'MARCUS',
        positions,
        yaws,
        health: Math.round(game.combat?.health ?? 100),
        armor: Math.round(game.combat?.armor ?? 50),
        stamina: Math.round(game.combat?.stamina ?? 100),
        currentWeapon: game.combat?.currentSlot || 'FISTS',
        unlockedWeapons: extractUnlockedWeapons(game.combat),
      },
      vehicle: {
        pos: { x: +carPos.x.toFixed(3), y: +carPos.y.toFixed(3), z: +carPos.z.toFixed(3) },
        yaw: +carYaw.toFixed(4),
        paintIndex: game.vehicle?.paintIndex ?? 0,
        headlightsOn: Boolean(game.vehicle?.headlightsOn),
      },
      ownership: {
        ownedProperties: Array.isArray(game.ownership?.state?.ownedProperties)
          ? [...game.ownership.state.ownedProperties]
          : [],
        ownedVehicles: Array.isArray(game.ownership?.state?.ownedVehicles)
          ? [...game.ownership.state.ownedVehicles]
          : [],
        equippedOutfit: game.ownership?.state?.equippedOutfit || 'streetwear',
        fullState: ownershipExport,
      },
      missions: {
        activeMissionId: game.missions?.activeMission?.id || null,
        completedIds,
        medals,
        moralChoices,
      },
      world: {
        clockHours: +(game.clockHours ?? 18.16).toFixed(4),
        weather: game.weatherTime?.targetWeather || 'clear',
        wetness: +(game.weatherTime?.getWetness?.() ?? 0).toFixed(3),
      },
    };
  }

  saveSlot(slotId, game) {
    const canonical = normalizeSlotId(slotId);
    if (!canonical) return null;
    const payload = this.gatherGameState(game, canonical);
    if (!payload) return null;
    const ok = safeWriteStorage(this.getSlotKey(canonical), payload);
    return ok ? payload : null;
  }

  writeSlot(slotId, payload) {
    const canonical = normalizeSlotId(slotId);
    if (!canonical || !payload || typeof payload !== 'object') return false;
    const wrapped = {
      version: SAVE_VERSION,
      slotId: canonical,
      timestamp: payload.timestamp || payload.savedAt || Date.now(),
      ...payload,
    };
    return safeWriteStorage(this.getSlotKey(canonical), wrapped);
  }

  readSlot(slotId) {
    const canonical = normalizeSlotId(slotId);
    if (!canonical) return null;
    const data = safeReadStorage(this.getSlotKey(canonical));
    if (!data || (data.version !== undefined && data.version !== SAVE_VERSION)) return null;
    return data;
  }

  listSlots() {
    return SAVE_SLOTS.map((slotId) => ({
      slotId,
      label: slotId === 'autosave' ? 'AUTOSAVE' : `SLOT ${slotId.replace('slot', '')}`,
      data: this.readSlot(slotId),
    }));
  }

  deleteSlot(slotId) {
    const canonical = normalizeSlotId(slotId);
    if (!canonical) return false;
    return safeRemoveStorage(this.getSlotKey(canonical));
  }

  applyGameState(game, data) {
    if (!game || !data) return false;

    // 1. Disembark vehicle or craft cleanly before restoring world positions
    if (game.aircraftWatercraft?.isPiloting) {
      const craftRes = game.aircraftWatercraft.exit?.();
      if (craftRes?.driver) {
        craftRes.driver.pivot.visible = true;
        craftRes.driver.inVehicle = false;
      }
    }
    if (game.vehicle?.state === 'driving' || game.vehicle?.state === 'entering') {
      const res = game.vehicle.exit();
      if (res?.driver) {
        res.driver.pivot.visible = true;
        res.driver.inVehicle = false;
      }
    }

    // 2. Restore wallet
    const savedCredits = data.wallet?.credits ?? data.credits;
    if (typeof savedCredits === 'number') {
      game.credits = Math.max(0, Math.round(savedCredits));
      window.__viceCredits = game.credits;
      window.dispatchEvent(
        new CustomEvent('vice:credits-changed', { detail: { total: game.credits, delta: 0 } })
      );
    }

    // 3. Restore protagonists & active character
    if (data.player?.positions && game.player?.getAll) {
      for (const ch of game.player.getAll()) {
        const savedPos = data.player.positions[ch.key];
        if (savedPos) {
          ch.pivot.position.set(savedPos.x, savedPos.y, savedPos.z);
          ch.vel?.set?.(0, 0, 0);
        }
        if (typeof data.player.yaws?.[ch.key] === 'number') {
          ch.yaw = data.player.yaws[ch.key];
        }
      }
      const cur = game.player.getActive?.();
      if (data.player.activeCharacter && cur && cur.key !== data.player.activeCharacter) {
        game.player.switchCharacter?.();
      }
      game._updateCharacterBadge?.(game.player.getActive?.());
      game.player.snapCameraToActive?.();
    } else if (data.pos && game.player?.getActive) {
      const active = game.player.getActive();
      if (active && data.characterKey && active.key !== data.characterKey) {
        game.player.switchCharacter?.();
      }
      const ch = game.player.getActive();
      if (ch) {
        ch.pivot.position.set(data.pos.x, data.pos.y, data.pos.z);
        ch.yaw = data.pos.yaw || 0;
        ch.vel?.set?.(0, 0, 0);
        game._updateCharacterBadge?.(ch);
        game.player.snapCameraToActive?.();
      }
    }

    // 4. Restore vitals & weapons (handling combat.unlocked properly)
    if (game.combat) {
      const hp = data.player?.health ?? data.health;
      const ap = data.player?.armor ?? data.armor;
      const stm = data.player?.stamina ?? data.stamina;
      if (typeof hp === 'number') game.combat.health = hp;
      if (typeof ap === 'number') game.combat.armor = ap;
      if (typeof stm === 'number') game.combat.stamina = stm;

      if (Array.isArray(data.player?.unlockedWeapons)) {
        for (const w of data.player.unlockedWeapons) {
          game.combat.unlockWeapon?.(w, 60);
          if (game.combat.unlocked instanceof Set) {
            game.combat.unlocked.add(w);
          } else if (game.combat.unlocked && typeof game.combat.unlocked === 'object' && !Array.isArray(game.combat.unlocked)) {
            game.combat.unlocked[w] = true;
          }
        }
      }
      if (data.player?.currentWeapon !== undefined && game.combat.selectWeapon) {
        game.combat.selectWeapon(data.player.currentWeapon);
      }
      game.combat._emitSurvival?.();
      game.combat._refreshHUD?.();
    }

    // 5. Restore customized supercar
    if (data.vehicle && game.vehicle) {
      const body = game.vehicle.chassisBody || game.vehicle.body;
      if (body && data.vehicle.pos) {
        body.position.set(data.vehicle.pos.x, data.vehicle.pos.y + 0.25, data.vehicle.pos.z);
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.quaternion.setFromEuler(0, data.vehicle.yaw || 0, 0);
        body.wakeUp?.();
        game.vehicle.syncVisuals?.();
      }
      if (typeof data.vehicle.paintIndex === 'number' && typeof game.vehicle.setPaint === 'function') {
        game.vehicle.setPaint(data.vehicle.paintIndex);
      } else if (typeof data.vehicle.paintIndex === 'number' && game.vehicle.cyclePaint) {
        let guard = 0;
        while (game.vehicle.paintIndex !== data.vehicle.paintIndex && guard++ < 12) {
          game.vehicle.cyclePaint();
        }
      }
      if (
        typeof data.vehicle.headlightsOn === 'boolean' &&
        game.vehicle.headlightsOn !== data.vehicle.headlightsOn
      ) {
        game.vehicle.toggleHeadlights?.();
      }
    }

    // 6. Restore ownership & wardrobe
    if (data.ownership?.fullState && game.ownership?.importState) {
      game.ownership.importState(data.ownership.fullState);
    } else if (data.ownership && game.ownership?.state) {
      game.ownership.state.ownedProperties = Array.isArray(data.ownership.ownedProperties)
        ? [...data.ownership.ownedProperties]
        : [];
      game.ownership.state.ownedVehicles = Array.isArray(data.ownership.ownedVehicles)
        ? [...data.ownership.ownedVehicles]
        : [];
      game.ownership.state.equippedOutfit = data.ownership.equippedOutfit || 'streetwear';
      game.ownership.applyEquippedOutfit?.(game.ownership.state.equippedOutfit);
      game.ownership.refreshOwnershipMarkers?.();
    } else if (data.ownershipState && game.ownership?.importState) {
      game.ownership.importState(data.ownershipState);
    }

    // 7. Restore 50-mission progress, medals & moral choices
    if (data.missions && game.missions) {
      if (game.missions.completed instanceof Set) {
        game.missions.completed.clear();
        for (const id of data.missions.completedIds || []) {
          game.missions.completed.add(Number(id) || id);
        }
      }
      if (data.missions.medals) {
        if (game.missions.medals instanceof Map) {
          game.missions.medals.clear();
          for (const [k, v] of Object.entries(data.missions.medals)) {
            game.missions.medals.set(k, v);
          }
        } else {
          game.missions.medals = { ...data.missions.medals };
        }
      }
      if (data.missions.moralChoices) {
        game.cutscene?.importChoices?.(data.missions.moralChoices);
        if (game.missions.moralChoices instanceof Map) {
          game.missions.moralChoices.clear();
          for (const [k, v] of Object.entries(data.missions.moralChoices)) {
            game.missions.moralChoices.set(k, v);
          }
        } else {
          game.missions.moralChoices = { ...data.missions.moralChoices };
        }
      }
      if (data.missions.activeMissionId) {
        game.missions.startMission?.(data.missions.activeMissionId, { silentIntro: true, silent: true });
      }
    } else if (data.missionProgress) {
      game.missions?.importProgress?.(data.missionProgress);
      if (data.choices) game.cutscene?.importChoices?.(data.choices);
    }

    // 8. Restore world clock, weather & wetness
    const savedClock = data.world?.clockHours ?? data.clockHours;
    if (typeof savedClock === 'number') {
      game.clockHours = savedClock;
      if (typeof game.weatherTime?.setTime === 'function') {
        game.weatherTime.setTime(game.clockHours);
      } else {
        game.weatherTime?.setTimeOfDay?.(game.clockHours);
      }
    }
    if (data.world?.weather) {
      game.weatherTime?.setWeather?.(data.world.weather, true);
      game.weatherLabel = String(data.world.weather).toUpperCase();
    }
    if (typeof data.world?.wetness === 'number' && game.weatherTime) {
      game.weatherTime.wetness = data.world.wetness;
      if (game.weatherTime.sharedUniforms?.uWetness) {
        game.weatherTime.sharedUniforms.uWetness.value = data.world.wetness;
      }
    }

    // Clear heat cleanly on load
    game.wanted?.setWantedLevel?.(0);
    game._syncStatusHUD?.();
    game.atmosphere?.forcePMREMBake?.();
    return true;
  }

  loadSlot(slotId, game) {
    const data = this.readSlot(slotId);
    if (!data) return null;
    const ok = this.applyGameState(game, data);
    return ok ? data : null;
  }

  tickAutosave(dt, game) {
    if (!game || game.pauseOpen) return;
    this._autosaveCooldown -= Math.min(dt || 0, 0.2);
    if (this._autosaveCooldown <= 0) {
      this._autosaveCooldown = 90;
      this.saveSlot('autosave', game);
    }
  }
}
