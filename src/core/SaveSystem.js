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

/**
 * 3-Slot Manual Save/Load + Autosave & Persistent Settings Manager:
 * Persists wallet, owned properties, customized vehicles, wardrobe, 50-mission progress,
 * medals, moral choices, world time/weather, protagonist positions, and user audio/GFX/camera settings.
 */
export class SaveSystem {
  constructor() {
    this._autosaveCooldown = 90;
  }

  getSlotKey(slotId) {
    return `${SAVE_KEY_PREFIX}${slotId}`;
  }

  loadSettings() {
    const stored = safeReadStorage(SETTINGS_KEY);
    if (!stored || typeof stored !== 'object') {
      return {
        ...DEFAULT_SETTINGS,
        volumes: { ...DEFAULT_SETTINGS.volumes },
      };
    }
    return {
      volumes: {
        ...DEFAULT_SETTINGS.volumes,
        ...(stored.volumes || {}),
      },
      quality: ['high', 'medium', 'low'].includes(stored.quality) ? stored.quality : 'high',
      cameraSensitivity: THREE.MathUtils.clamp(
        Number(stored.cameraSensitivity) || 1.0,
        0.3,
        2.5
      ),
    };
  }

  saveSettings(settings) {
    const clean = {
      volumes: {
        ...DEFAULT_SETTINGS.volumes,
        ...(settings?.volumes || {}),
      },
      quality: ['high', 'medium', 'low'].includes(settings?.quality) ? settings.quality : 'high',
      cameraSensitivity: THREE.MathUtils.clamp(
        Number(settings?.cameraSensitivity) || 1.0,
        0.3,
        2.5
      ),
    };
    safeWriteStorage(SETTINGS_KEY, clean);
    return clean;
  }

  gatherGameState(game, slotId = 'slot1') {
    if (!game) return null;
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
      game.missions?.moralChoices || game.missions?.choices || game.cutscene?.choices
    );

    const activePos = active?.pivot?.position || carPos;
    const regionName = game._getRegionAt
      ? game._getRegionAt(activePos.x, activePos.z)
      : 'OCEAN DRIVE';

    const now = new Date();
    return {
      version: SAVE_VERSION,
      slotId,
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
        unlockedWeapons: game.combat?.unlockedWeapons
          ? Array.from(game.combat.unlockedWeapons)
          : game.combat?.weapons
            ? Object.keys(game.combat.weapons).filter((w) => game.combat.weapons[w]?.unlocked)
            : [],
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
        equippedOutfit: game.ownership?.state?.equippedOutfit || 'default',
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
    if (!SAVE_SLOTS.includes(slotId)) return null;
    const payload = this.gatherGameState(game, slotId);
    if (!payload) return null;
    const ok = safeWriteStorage(this.getSlotKey(slotId), payload);
    return ok ? payload : null;
  }

  readSlot(slotId) {
    if (!SAVE_SLOTS.includes(slotId)) return null;
    const data = safeReadStorage(this.getSlotKey(slotId));
    if (!data || data.version !== SAVE_VERSION) return null;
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
    if (!SAVE_SLOTS.includes(slotId)) return false;
    return safeRemoveStorage(this.getSlotKey(slotId));
  }

  applyGameState(game, data) {
    if (!game || !data) return false;

    // 1. Disembark vehicle cleanly before restoring world positions
    if (game.vehicle?.state === 'driving' || game.vehicle?.state === 'entering') {
      const res = game.vehicle.exit();
      if (res?.driver) {
        res.driver.pivot.visible = true;
        res.driver.inVehicle = false;
      }
    }

    // 2. Restore wallet
    if (typeof data.wallet?.credits === 'number') {
      game.credits = Math.max(0, Math.round(data.wallet.credits));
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
    }

    // 4. Restore vitals & weapons
    if (game.combat) {
      if (typeof data.player?.health === 'number') game.combat.health = data.player.health;
      if (typeof data.player?.armor === 'number') game.combat.armor = data.player.armor;
      if (typeof data.player?.stamina === 'number') game.combat.stamina = data.player.stamina;
      if (Array.isArray(data.player?.unlockedWeapons)) {
        for (const w of data.player.unlockedWeapons) {
          game.combat.unlockWeapon?.(w);
        }
      }
      if (data.player?.currentWeapon && game.combat.selectWeapon) {
        game.combat.selectWeapon(data.player.currentWeapon);
      }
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
    if (data.ownership && game.ownership?.state) {
      game.ownership.state.ownedProperties = Array.isArray(data.ownership.ownedProperties)
        ? [...data.ownership.ownedProperties]
        : [];
      game.ownership.state.ownedVehicles = Array.isArray(data.ownership.ownedVehicles)
        ? [...data.ownership.ownedVehicles]
        : [];
      game.ownership.state.equippedOutfit = data.ownership.equippedOutfit || 'default';
      game.ownership.applyEquippedOutfit?.(game.ownership.state.equippedOutfit);
      game.ownership.refreshOwnershipMarkers?.();
    }

    // 7. Restore 50-mission progress, medals & moral choices
    if (data.missions && game.missions) {
      if (game.missions.completed instanceof Set) {
        game.missions.completed.clear();
        for (const id of data.missions.completedIds || []) {
          game.missions.completed.add(id);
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
        if (game.missions.moralChoices instanceof Map) {
          game.missions.moralChoices.clear();
          for (const [k, v] of Object.entries(data.missions.moralChoices)) {
            game.missions.moralChoices.set(k, v);
          }
        } else {
          game.missions.moralChoices = { ...data.missions.moralChoices };
        }
      }
      if (data.missions.activeMissionId && !game.missions.activeMission) {
        game.missions.startMission?.(data.missions.activeMissionId, { silent: true });
      }
    }

    // 8. Restore world clock, weather & wetness
    if (data.world) {
      if (typeof data.world.clockHours === 'number') {
        game.clockHours = data.world.clockHours;
        game.weatherTime?.setTime?.(game.clockHours);
      }
      if (data.world.weather) {
        game.weatherTime?.setWeather?.(data.world.weather, true);
        game.weatherLabel = String(data.world.weather).toUpperCase();
      }
      if (typeof data.world.wetness === 'number' && game.weatherTime) {
        game.weatherTime.wetness = data.world.wetness;
        if (game.weatherTime.sharedUniforms?.uWetness) {
          game.weatherTime.sharedUniforms.uWetness.value = data.world.wetness;
        }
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
    this._autosaveCooldown -= dt;
    if (this._autosaveCooldown <= 0) {
      this._autosaveCooldown = 90;
      this.saveSlot('autosave', game);
    }
  }
}
