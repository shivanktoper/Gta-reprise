import * as THREE from 'three';

export const BILLBOARD_CHANNELS = ['tourism', 'news', 'stocks', 'synthwave', 'stadium'];

const STOCK_SYMBOLS = [
  { sym: 'VCX', price: '412.80', delta: '+4.2%', up: true },
  { sym: 'SUNS', price: '89.15', delta: '+2.8%', up: true },
  { sym: 'MALB', price: '164.40', delta: '-1.1%', up: false },
  { sym: 'OCNV', price: '231.05', delta: '+6.4%', up: true },
  { sym: 'AMMU', price: '548.90', delta: '+8.7%', up: true },
  { sym: 'FLSH', price: '73.20', delta: '-0.6%', up: false },
  { sym: 'VCPD', price: '118.50', delta: '+1.9%', up: true },
];

/**
 * Dynamic HTML5 Canvas-powered Billboard, Bus Shelter, Highway Gantry & Stadium Jumbotron System.
 * Renders live animated Miami tourism promos, Wanted-Level-reactive breaking news tickers,
 * stock exchanges, and synthwave visualizers at ~24fps staggered updates for 60fps performance.
 */
export class LiveBillboardSystem {
  constructor(scene, { maxAnisotropy = 8 } = {}) {
    this.scene = scene;
    this.maxAnisotropy = maxAnisotropy;
    this.screens = [];
    this.channelTextures = new Map();
    this._frameCounter = 0;

    // Pre-build shared channel canvases (one per channel type keeps VRAM & CPU ultra-lean)
    for (const ch of BILLBOARD_CHANNELS) {
      const isStadium = ch === 'stadium';
      const w = isStadium ? 1024 : 768;
      const h = isStadium ? 512 : 384;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = maxAnisotropy;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;

      this.channelTextures.set(ch, {
        channel: ch,
        canvas,
        ctx,
        texture,
        width: w,
        height: h,
        scrollOffset: Math.random() * 400,
        lastDrawTime: -1,
      });
    }
  }

  /**
   * Creates and mounts a framed Times-Square-style billboard, bus shelter ad, gantry or stadium screen.
   */
  createBillboard({
    channel = 'tourism',
    width = 14,
    height = 7,
    position = new THREE.Vector3(),
    rotationY = 0,
    doubleSided = false,
    addFrame = true,
    isGantry = false,
  } = {}) {
    const chKey = BILLBOARD_CHANNELS.includes(channel) ? channel : 'tourism';
    const entry = this.channelTextures.get(chKey);

    const group = new THREE.Group();
    group.position.copy(position);
    group.rotation.y = rotationY;
    group.name = `LiveBillboard_${chKey}`;

    const mat = new THREE.MeshStandardMaterial({
      map: entry.texture,
      emissiveMap: entry.texture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.1,
    });

    const screenGeo = new THREE.PlaneGeometry(width, height);
    const frontScreen = new THREE.Mesh(screenGeo, mat);
    frontScreen.position.z = 0.22;
    group.add(frontScreen);

    if (doubleSided) {
      const backScreen = new THREE.Mesh(screenGeo, mat);
      backScreen.rotation.y = Math.PI;
      backScreen.position.z = -0.22;
      group.add(backScreen);
    }

    if (addFrame) {
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#181a24',
        roughness: 0.55,
        metalness: 0.72,
      });
      const backing = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.55, height + 0.55, 0.36),
        frameMat
      );
      backing.castShadow = true;
      backing.receiveShadow = true;
      group.add(backing);

      if (isGantry) {
        const legGeo = new THREE.CylinderGeometry(0.24, 0.28, Math.max(8, position.y), 10);
        const legL = new THREE.Mesh(legGeo, frameMat);
        legL.position.set(-width * 0.48, -position.y * 0.5, 0);
        const legR = new THREE.Mesh(legGeo, frameMat);
        legR.position.set(width * 0.48, -position.y * 0.5, 0);
        group.add(legL, legR);
      }
    }

    this.scene.add(group);
    this.screens.push({ group, material: mat, channel: chKey });
    return group;
  }

  /**
   * Mounts a live channel texture directly onto an existing scene Mesh (e.g. bus shelter or stadium jumbotron).
   */
  mountToMesh(mesh, channel = 'news', emissiveIntensity = 1.2) {
    if (!mesh) return null;
    const chKey = BILLBOARD_CHANNELS.includes(channel) ? channel : 'news';
    const entry = this.channelTextures.get(chKey);

    const mat = new THREE.MeshStandardMaterial({
      map: entry.texture,
      emissiveMap: entry.texture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity,
      roughness: 0.22,
      metalness: 0.08,
    });
    mesh.material = mat;
    this.screens.push({ group: mesh, material: mat, channel: chKey });
    return mat;
  }

  _drawScanlines(ctx, w, h, alpha = 0.14) {
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1.5);
    }
  }

  _renderTourism(entry, elapsed, state) {
    const { ctx, width: w, height: h } = entry;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1e0b36');
    grad.addColorStop(0.55, '#a8266f');
    grad.addColorStop(1, '#ff7d45');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Animated retro sunset disc with Venetian blind bars
    const sunX = w * 0.72;
    const sunY = h * 0.48 + Math.sin(elapsed * 0.8) * 6;
    const sunR = h * 0.31;
    const sunGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
    sunGrad.addColorStop(0, '#fff29e');
    sunGrad.addColorStop(0.6, '#ff6d5e');
    sunGrad.addColorStop(1, '#d91f7a');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Horizontal cut bars across bottom half of sun
    ctx.fillStyle = '#992266';
    for (let i = 0; i < 5; i++) {
      const barY = sunY + sunR * (0.12 + i * 0.17);
      const barH = 3 + i * 2.2;
      ctx.fillRect(sunX - sunR, barY, sunR * 2, barH);
    }

    // Shimmering ocean strip
    ctx.fillStyle = '#12183b';
    ctx.fillRect(0, h * 0.73, w, h * 0.27);
    ctx.fillStyle = 'rgba(255, 190, 120, 0.55)';
    for (let i = 0; i < 12; i++) {
      const waveW = 45 + Math.sin(elapsed * 2.2 + i) * 28;
      const wy = h * 0.76 + i * 6.5;
      ctx.fillRect(sunX - waveW * 0.5 + Math.sin(elapsed * 3 + i) * 14, wy, waveW, 2.5);
    }

    // Palm silhouettes swaying
    const sway = Math.sin(elapsed * 1.4) * 8;
    ctx.strokeStyle = '#0d061c';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.88);
    ctx.quadraticCurveTo(w * 0.16, h * 0.5, w * 0.19 + sway, h * 0.26);
    ctx.stroke();

    ctx.fillStyle = '#0d061c';
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * Math.PI * 2 + Math.sin(elapsed * 1.4 + a) * 0.08;
      ctx.beginPath();
      ctx.ellipse(
        w * 0.19 + sway + Math.cos(ang) * 44,
        h * 0.26 + Math.sin(ang) * 22,
        46,
        10,
        ang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Neon Headline
    ctx.textAlign = 'left';
    ctx.shadowColor = '#3cf2ff';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#e8fcff';
    ctx.font = '900 46px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.fillText('VISIT VICE BEACH', w * 0.07, h * 0.24);

    ctx.shadowColor = '#ff4eb8';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ff72cb';
    ctx.font = '700 24px "Trebuchet MS", sans-serif';
    ctx.fillText('SUNSET BOULEVARD • OCEAN DRIVE • PALM BAY', w * 0.07, h * 0.36);

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(10, 12, 26, 0.78)';
    ctx.fillRect(0, h - 46, w, 46);
    ctx.fillStyle = '#70f5ff';
    ctx.font = '700 20px monospace';
    const temp = state.weather === 'storm' ? '74°F STORM' : state.weather === 'haze' ? '89°F HUMID' : '86°F SUNNY';
    ctx.fillText(`LOCAL TIME ${state.formattedTime || '17:45'}   |   ${temp}   |   PARADISE AWAITS`, 26, h - 16);

    this._drawScanlines(ctx, w, h, 0.1);
  }

  _renderNews(entry, elapsed, state) {
    const { ctx, width: w, height: h } = entry;
    const wanted = state.wantedLevel || 0;
    const isEmergency = wanted >= 3;
    const isPursuit = wanted >= 1;

    // Deep broadcast background
    ctx.fillStyle = isEmergency ? '#22060d' : '#081229';
    ctx.fillRect(0, 0, w, h);

    // Top network header
    ctx.fillStyle = isPursuit ? '#d91638' : '#0e47a1';
    ctx.fillRect(0, 0, w, 64);

    // Blinking LIVE badge
    const blink = Math.sin(elapsed * 6.0) > -0.2;
    if (blink) {
      ctx.fillStyle = '#ff2a4b';
      ctx.fillRect(20, 14, 90, 36);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LIVE', 65, 40);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 28px "Trebuchet MS", sans-serif';
    ctx.fillText('VICE 7 ACTION NEWS', 128, 42);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe082';
    ctx.font = '700 22px monospace';
    ctx.fillText(state.formattedTime || '17:45', w - 24, 41);

    // Main breaking news card
    ctx.textAlign = 'left';
    let headline = 'TRAFFIC FLOWING SMOOTHLY ON OCEAN DRIVE';
    let subline = 'BEACHFRONT HOTELS REPORT RECORD TOURIST SEASON • COAST GUARD CLEAR';
    let ticker =
      'VICE 7 WEATHER: ' +
      (state.weatherLabel || 'CLEAR TROPICAL SUN') +
      ' +++ MAYOR PROMISES NEW OCEANFRONT PROMENADE +++ FLASH FM LIVE AT MALIBU CLUB +++ ';

    if (wanted >= 5) {
      headline = 'CITYWIDE EMERGENCY: LEVEL 5 LOCKDOWN';
      subline = 'ARMORED UNITS & CHOPPERS DEPLOYED • RESIDENTS ADVISED TO SHELTER INDOORS';
      ticker =
        'URGENT VCPD ALERT: SUSPECT MARCUS ARMED & EXTREME DANGER +++ ALL BRIDGES SEALED +++ STAY OFF MAIN BOULEVARDS +++ ';
    } else if (wanted >= 3) {
      headline = 'HIGH-SPEED VCPD PURSUIT IN DOWNTOWN';
      subline = `WANTED LEVEL ${wanted} • SWAT & INTERCEPTORS CONVERGING ON STRIP`;
      ticker =
        'BREAKING: MULTIPLE CRUISERS ENGAGED IN DOWNTOWN CHASE +++ AVOID OCEAN DRIVE INTERSECTIONS +++ ';
    } else if (wanted >= 1) {
      headline = 'VCPD DISPATCH: ACTIVE STREET PURSUIT';
      subline = `WANTED LEVEL ${wanted} • PATROL UNITS RESPONDING NEAR VICE BEACH`;
      ticker =
        'POLICE SCANNER: SUSPECT SPOTTED NEAR DOWNTOWN PLAZA +++ REPORT SUSPICIOUS VEHICLES TO 911 +++ ';
    } else if (state.weather === 'storm') {
      headline = 'SEVERE TROPICAL THUNDERSTORM WARNING';
      subline = 'FLASH FLOODING ON DOWNTOWN ASPHALT • REDUCE SPEED ON WET ROADS';
      ticker =
        'NATIONAL WEATHER SERVICE: HEAVY LIGHTNING & GALE WINDS ACROSS VICE BAY +++ SEEK SHELTER IMMEDIATELY +++ ';
    }

    ctx.fillStyle = isPursuit ? '#ff4a68' : '#40c4ff';
    ctx.font = '800 20px sans-serif';
    ctx.fillText(isPursuit ? '>>> BREAKING BULLETIN <<<' : 'LOCAL REPORT', 28, 108);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.fillText(headline, 28, 158, w - 56);

    ctx.fillStyle = '#c5d6f5';
    ctx.font = '600 20px sans-serif';
    ctx.fillText(subline, 28, 202, w - 56);

    // Wanted Stars indicator bar on right
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(28, 232, w - 56, 56);
    ctx.fillStyle = '#9bb5e0';
    ctx.font = '700 18px monospace';
    ctx.fillText('VCPD THREAT INDEX:', 44, 266);

    for (let s = 0; s < 5; s++) {
      ctx.fillStyle = s < wanted ? '#ffca28' : '#2a3759';
      ctx.font = '900 30px sans-serif';
      ctx.fillText('★', 270 + s * 42, 270);
    }

    // Scrolling news ticker at bottom
    ctx.fillStyle = '#f5b800';
    ctx.fillRect(0, h - 54, w, 54);
    ctx.fillStyle = '#0c0d14';
    ctx.font = '900 23px sans-serif';
    entry.scrollOffset = (entry.scrollOffset + 6.5) % 1400;
    const tx = w - entry.scrollOffset;
    ctx.fillText(ticker + ticker, tx, h - 19);

    this._drawScanlines(ctx, w, h, 0.12);
  }

  _renderStocks(entry, elapsed, state) {
    const { ctx, width: w, height: h } = entry;
    ctx.fillStyle = '#050b12';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(40, 210, 180, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    ctx.fillStyle = '#0e2433';
    ctx.fillRect(0, 0, w, 58);
    ctx.fillStyle = '#38f2af';
    ctx.font = '900 28px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('VICE STOCK EXCHANGE (VCX)', 24, 39);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#7ce8ff';
    ctx.font = '700 20px monospace';
    ctx.fillText(`INDEX 14,820.4  ${state.formattedTime || '17:45'}`, w - 24, 38);

    // Animated Sparkline Graph
    ctx.strokeStyle = '#38f2af';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const gx = 30 + (i / 24) * (w - 60);
      const gy = h * 0.48 + Math.sin(i * 0.55 + elapsed * 1.8) * 44 + Math.cos(i * 1.2 - elapsed) * 20;
      if (i === 0) ctx.moveTo(gx, gy);
      else ctx.lineTo(gx, gy);
    }
    ctx.stroke();

    // Scrolling Stock Ticker Strip
    ctx.fillStyle = '#0b1824';
    ctx.fillRect(0, h - 76, w, 76);
    entry.scrollOffset = (entry.scrollOffset + 5.2) % 1300;
    ctx.textAlign = 'left';
    ctx.font = '800 26px monospace';

    let xCursor = w - entry.scrollOffset;
    for (let loop = 0; loop < 2; loop++) {
      for (const st of STOCK_SYMBOLS) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(st.sym, xCursor, h - 30);
        ctx.fillStyle = st.up ? '#3cf59b' : '#ff4d6d';
        ctx.fillText(` ${st.price} (${st.delta})   •   `, xCursor + 68, h - 30);
        xCursor += 310;
      }
    }

    this._drawScanlines(ctx, w, h, 0.14);
  }

  _renderSynthwave(entry, elapsed) {
    const { ctx, width: w, height: h } = entry;
    ctx.fillStyle = '#0d041c';
    ctx.fillRect(0, 0, w, h);

    // Horizon perspective grid
    const horizon = h * 0.52;
    const gridGrad = ctx.createLinearGradient(0, horizon, 0, h);
    gridGrad.addColorStop(0, '#2a0845');
    gridGrad.addColorStop(1, '#080212');
    ctx.fillStyle = gridGrad;
    ctx.fillRect(0, horizon, w, h - horizon);

    ctx.strokeStyle = '#ff3db8';
    ctx.lineWidth = 2;
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + i * 24, horizon);
      ctx.lineTo(w * 0.5 + i * 115, h);
      ctx.stroke();
    }
    const scroll = (elapsed * 45) % 32;
    for (let y = horizon + scroll; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Spectrum analyzer bars
    const bars = 28;
    const barW = (w - 80) / bars;
    for (let i = 0; i < bars; i++) {
      const amp = 0.25 + 0.75 * Math.abs(Math.sin(elapsed * 4.5 + i * 0.45) * Math.cos(elapsed * 2.1 + i * 0.2));
      const bh = amp * (h * 0.36);
      const bx = 40 + i * barW;
      const barGrad = ctx.createLinearGradient(0, horizon - bh, 0, horizon);
      barGrad.addColorStop(0, '#44f5ff');
      barGrad.addColorStop(1, '#ff3db8');
      ctx.fillStyle = barGrad;
      ctx.fillRect(bx + 3, horizon - bh, barW - 6, bh);
    }

    ctx.textAlign = 'center';
    ctx.shadowColor = '#44f5ff';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px "Trebuchet MS", sans-serif';
    ctx.fillText('FLASH FM 98.4', w * 0.5, 62);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ff8de0';
    ctx.font = '700 20px monospace';
    ctx.fillText('NON-STOP SYNTHWAVE • VICE CITY NIGHTS', w * 0.5, 96);

    this._drawScanlines(ctx, w, h, 0.14);
  }

  _renderStadium(entry, elapsed, state) {
    const { ctx, width: w, height: h } = entry;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#071c36');
    grad.addColorStop(1, '#1c0b33');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Stadium header
    ctx.fillStyle = '#00d4ff';
    ctx.fillRect(0, 0, w, 68);
    ctx.fillStyle = '#071324';
    ctx.font = '900 34px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VICE MEMORIAL STADIUM — LIVE JUMBOTRON', w * 0.5, 46);

    // Team scoreboxes
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(48, 108, w * 0.4, 230);
    ctx.fillRect(w * 0.55, 108, w * 0.4, 230);

    ctx.fillStyle = '#ff57b9';
    ctx.font = '900 34px sans-serif';
    ctx.fillText('VICE MAMBAS', w * 0.25, 165);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 96px monospace';
    ctx.fillText('28', w * 0.25, 285);

    ctx.fillStyle = '#40e8ff';
    ctx.font = '900 34px sans-serif';
    ctx.fillText('LIBERTY SHARKS', w * 0.75, 165);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 96px monospace';
    ctx.fillText('24', w * 0.75, 285);

    // Animated crowd cheer banner
    const pulse = 0.6 + 0.4 * Math.sin(elapsed * 5.2);
    ctx.fillStyle = `rgba(255, 210, 64, ${pulse})`;
    ctx.font = '900 40px "Arial Black", sans-serif';
    const banner = state.wantedLevel >= 3 ? 'SECURITY ALERT — STAY IN SEATS' : 'MAKE SOME NOISE!!  4TH QTR 02:14';
    ctx.fillText(banner, w * 0.5, 425);

    ctx.fillStyle = '#9cdbff';
    ctx.font = '700 22px monospace';
    ctx.fillText(`STADIUM CONDITIONS: ${state.weatherLabel || 'CLEAR'} • ${state.formattedTime || '17:45'}`, w * 0.5, h - 24);

    this._drawScanlines(ctx, w, h, 0.12);
  }

  /**
   * Updates animated canvas textures (staggered ~24fps per channel) and adjusts emissive power for night/day.
   */
  update(dt, elapsed, state = {}) {
    this._frameCounter++;
    const nightFactor = state.nightFactor ?? 0.35;
    const emissiveGain = 0.85 + nightFactor * 0.95;

    for (let i = 0; i < this.screens.length; i++) {
      this.screens[i].material.emissiveIntensity = emissiveGain;
    }

    const channels = BILLBOARD_CHANNELS;
    // Update up to 2 channels per render frame for ultra-smooth 60fps performance
    const firstIdx = this._frameCounter % channels.length;
    const secondIdx = (firstIdx + 2) % channels.length;
    const toUpdate = [channels[firstIdx], channels[secondIdx]];

    for (const ch of toUpdate) {
      const entry = this.channelTextures.get(ch);
      if (!entry) continue;
      if (elapsed - entry.lastDrawTime < 0.042 && entry.lastDrawTime >= 0) continue;
      entry.lastDrawTime = elapsed;

      switch (ch) {
        case 'tourism':
          this._renderTourism(entry, elapsed, state);
          break;
        case 'news':
          this._renderNews(entry, elapsed, state);
          break;
        case 'stocks':
          this._renderStocks(entry, elapsed, state);
          break;
        case 'synthwave':
          this._renderSynthwave(entry, elapsed);
          break;
        case 'stadium':
          this._renderStadium(entry, elapsed, state);
          break;
      }
      entry.texture.needsUpdate = true;
    }
  }

  dispose() {
    for (const entry of this.channelTextures.values()) {
      entry.texture.dispose();
    }
    this.channelTextures.clear();
    for (const s of this.screens) {
      s.material.dispose();
    }
    this.screens.length = 0;
  }
}
