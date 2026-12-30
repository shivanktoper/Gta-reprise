// src/characters/AutoRigLoader.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const TARGET_HEIGHT = 1.78;

const BONE_ALIASES = {
  hips: /(?:^|[:_.\s])(hips?|pelvis|root_?hip)$/i,
  spine: /(?:^|[:_.\s])(spine|spine0?1|waist|abdomen)$/i,
  spine1: /(?:^|[:_.\s])(spine1|spine0?2|chest|torso)$/i,
  spine2: /(?:^|[:_.\s])(spine2|spine0?3|upper_?chest)$/i,
  neck: /(?:^|[:_.\s])(neck|neck0?1)$/i,
  head: /(?:^|[:_.\s])(head)$/i,
  leftShoulder: /(?:^|[:_.\s])(left|l)[_.\s]?(shoulder|clavicle)$/i,
  leftUpperArm: /(?:^|[:_.\s])(left|l)[_.\s]?(arm|upper_?arm)$/i,
  leftLowerArm: /(?:^|[:_.\s])(left|l)[_.\s]?(forearm|lower_?arm|elbow)$/i,
  leftHand: /(?:^|[:_.\s])(left|l)[_.\s]?(hand|wrist)$/i,
  rightShoulder: /(?:^|[:_.\s])(right|r)[_.\s]?(shoulder|clavicle)$/i,
  rightUpperArm: /(?:^|[:_.\s])(right|r)[_.\s]?(arm|upper_?arm)$/i,
  rightLowerArm: /(?:^|[:_.\s])(right|r)[_.\s]?(forearm|lower_?arm|elbow)$/i,
  rightHand: /(?:^|[:_.\s])(right|r)[_.\s]?(hand|wrist)$/i,
  leftUpperLeg: /(?:^|[:_.\s])(left|l)[_.\s]?(up_?leg|thigh|upper_?leg)$/i,
  leftLowerLeg: /(?:^|[:_.\s])(left|l)[_.\s]?(leg|shin|calf|lower_?leg|knee)$/i,
  leftFoot: /(?:^|[:_.\s])(left|l)[_.\s]?(foot|ankle)$/i,
  leftToe: /(?:^|[:_.\s])(left|l)[_.\s]?(toe_?base|toe|ball)$/i,
  rightUpperLeg: /(?:^|[:_.\s])(right|r)[_.\s]?(up_?leg|thigh|upper_?leg)$/i,
  rightLowerLeg: /(?:^|[:_.\s])(right|r)[_.\s]?(leg|shin|calf|lower_?leg|knee)$/i,
  rightFoot: /(?:^|[:_.\s])(right|r)[_.\s]?(foot|ankle)$/i,
  rightToe: /(?:^|[:_.\s])(right|r)[_.\s]?(toe_?base|toe|ball)$/i,
};

const CLIP_ALIASES = {
  idle: /\b(idle|stand|breath|relax|wait)\b/i,
  walk: /\b(walk|stroll|strut|pace)\b/i,
  run: /\b(run|sprint|jog|dash)\b/i,
  turn: /\b(turn|pivot)\b/i,
  dance: /\b(dance|samba|groove)\b/i,
  agree: /\b(agree|nod|wave|greet)\b/i,
};

const NPC_WARDROBE_PALETTES = [
  { skin: '#d49872', jacket: '#e05b7b', shirt: '#f6efe8', pants: '#232a3b', shoe: '#e8e2da', hair: '#1d1410' },
  { skin: '#a96844', jacket: '#1b9aa8', shirt: '#f2ece4', pants: '#bcae96', shoe: '#f2eee8', hair: '#141110' },
  { skin: '#e0ab86', jacket: '#39b08e', shirt: '#ffffff', pants: '#2d3446', shoe: '#dcd6ce', hair: '#4a2b1a' },
  { skin: '#7c482e', jacket: '#ebaa38', shirt: '#f8f4ee', pants: '#1c202b', shoe: '#ece8e0', hair: '#110f0f' },
  { skin: '#cc8a63', jacket: '#7d5cc6', shirt: '#f3ede5', pants: '#323a4f', shoe: '#242730', hair: '#311e15' },
  { skin: '#b97752', jacket: '#dc5448', shirt: '#ede6dc', pants: '#22364c', shoe: '#e2dbd2', hair: '#1e1613' },
  { skin: '#e4b392', jacket: '#2d72c4', shirt: '#f9f6f1', pants: '#c8b89f', shoe: '#ede8e0', hair: '#693c23' },
  { skin: '#95583b', jacket: '#d6689a', shirt: '#f5efe7', pants: '#252934', shoe: '#e4dfd7', hair: '#161211' },
  { skin: '#c4835b', jacket: '#283244', shirt: '#f2b862', pants: '#1e2430', shoe: '#e9e5dd', hair: '#271a14' },
  { skin: '#d89d76', jacket: '#c94c65', shirt: '#f4f0ea', pants: '#374151', shoe: '#dcd6ce', hair: '#3d2518' },
  { skin: '#865035', jacket: '#42a8b8', shirt: '#f6f2eb', pants: '#282d3a', shoe: '#f0ece5', hair: '#131010' },
  { skin: '#dfaa85', jacket: '#578b5e', shirt: '#f7f3ec', pants: '#2d313d', shoe: '#e5e0d8', hair: '#55321e' },
];

let npcCloneCounter = 0;
let sharedLoader = null;
let sharedDraco = null;
let sharedFabricNormalMap = null;

export function getSharedGLTFLoader() {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath('/draco/gltf/');
    sharedDraco.preload();
    sharedLoader.setDRACOLoader(sharedDraco);
  }
  return sharedLoader;
}

function getSharedFabricNormalMap() {
  if (sharedFabricNormalMap) return sharedFabricNormalMap;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const twill = ((x + y) % 4) < 2 ? 1.0 : -1.0;
      const warp = Math.sin((x / size) * Math.PI * 16) * 0.45;
      const weft = Math.sin((y / size) * Math.PI * 16) * 0.45;
      const nx = THREE.MathUtils.clamp(0.5 + (warp + twill * 0.25) * 0.28, 0, 1);
      const ny = THREE.MathUtils.clamp(0.5 + (weft - twill * 0.25) * 0.28, 0, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round(nx * 255);
      data[i + 1] = Math.round(ny * 255);
      data[i + 2] = 242;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.needsUpdate = true;
  sharedFabricNormalMap = tex;
  return tex;
}

function normalizeBoneKey(name) {
  return String(name || '')
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/^bip\d*[:_\s]?/i, '')
    .replace(/^armature[:_|]/i, '')
    .trim();
}

export function buildSemanticBoneMap(root) {
  const boneMap = {};
  const byName = new Map();
  const byNormalized = new Map();
  let primarySkinnedMesh = null;

  root.traverse((obj) => {
    if (obj.isSkinnedMesh && !primarySkinnedMesh) {
      primarySkinnedMesh = obj;
    }
    if (obj.isBone) {
      byName.set(obj.name, obj);
      byNormalized.set(normalizeBoneKey(obj.name).toLowerCase(), obj);
      for (const [semantic, regex] of Object.entries(BONE_ALIASES)) {
        if (!boneMap[semantic] && (regex.test(obj.name) || regex.test(normalizeBoneKey(obj.name)))) {
          boneMap[semantic] = obj;
        }
      }
    }
  });

  return { boneMap, byName, byNormalized, primarySkinnedMesh };
}

/**
 * Captures the rest-pose local transforms of all bones under a character root.
 */
export function captureRigRestPose(root) {
  const rest = new Map();
  root.traverse((obj) => {
    if (obj.isBone) {
      rest.set(obj, {
        position: obj.position.clone(),
        quaternion: obj.quaternion.clone(),
        scale: obj.scale.clone(),
      });
    }
  });
  root.userData._restPose = rest;
  return rest;
}

/**
 * Cleanly restores captured rest-pose bone transforms (prevents stuck arms/torso on Tab switch or exit).
 */
export function restoreRigPose(root, filterFn = null) {
  const rest = root?.userData?._restPose;
  if (!rest) return;
  for (const [bone, pose] of rest.entries()) {
    if (!filterFn || filterFn(bone)) {
      bone.position.copy(pose.position);
      bone.quaternion.copy(pose.quaternion);
      bone.scale.copy(pose.scale);
    }
  }
}

export const RIM_UNIFORMS = {
  uRimSunDirection: { value: new THREE.Vector3(-0.72, 0.26, -0.64).normalize() },
  uRimWarmColor: { value: new THREE.Color('#ff9a45') },
  uRimCoolColor: { value: new THREE.Color('#27e0ff') },
  uRimWarmIntensity: { value: 0.9 },
  uRimCoolIntensity: { value: 0.55 },
};

/**
 * Applies two-tone golden-hour Fresnel rim lighting, warm SSS wrap-diffuse on skin,
 * anisotropic hair highlights, glossy eye catchlights, and multi-zone Vice City streetwear
 * PBR shading (micro-weave fabric normal relief + sheen 0.45) onto MeshPhysicalMaterial.
 */
function applyCharacterShaders(material) {
  const rim = material.userData.viceRim || { strength: 1.0, power: 3.2 };
  const surfaceMode = material.userData.viceSurfaceType ?? 0.0;
  const street = material.userData.viceStreetwear || null;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, RIM_UNIFORMS);
    shader.uniforms.uRimStrength = { value: rim.strength };
    shader.uniforms.uRimPower = { value: rim.power };
    shader.uniforms.uSurfaceType = { value: surfaceMode };

    if (street) {
      shader.uniforms.uViceBindToPivot = { value: street.bindToPivot };
      shader.uniforms.uViceSkinColor = { value: street.skinColor };
      shader.uniforms.uViceShirtColor = { value: street.shirtColor };
      shader.uniforms.uVicePantsColor = { value: street.pantsColor };
      shader.uniforms.uViceShoeColor = { value: street.shoeColor };
      shader.uniforms.uViceHairColor = { value: street.hairColor };
      shader.uniforms.uViceJacketColor = { value: street.jacketColor };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform mat4 uViceBindToPivot;
          varying vec3 vViceBindPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vViceBindPos = ( uViceBindToPivot * vec4( position, 1.0 ) ).xyz;`
        );
    }

    const anchor = shader.fragmentShader.includes('#include <opaque_fragment>')
      ? '#include <opaque_fragment>'
      : '#include <output_fragment>';

    let frag = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uRimSunDirection;
      uniform vec3 uRimWarmColor;
      uniform vec3 uRimCoolColor;
      uniform float uRimWarmIntensity;
      uniform float uRimCoolIntensity;
      uniform float uRimStrength;
      uniform float uRimPower;
      uniform float uSurfaceType;
      ${street ? `
      varying vec3 vViceBindPos;
      uniform vec3 uViceSkinColor;
      uniform vec3 uViceShirtColor;
      uniform vec3 uVicePantsColor;
      uniform vec3 uViceShoeColor;
      uniform vec3 uViceHairColor;
      uniform vec3 uViceJacketColor;` : ''}`
    );

    if (street) {
      frag = frag
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 vp = vViceBindPos;
          float vZoneRough = 0.78;
          float vZoneSkin = 0.0;
          float vZoneCloth = 0.0;
          float vZoneHair = 0.0;
          vec3 zoneCol = uViceShirtColor;

          float twill = sin( vp.x * 230.0 + vp.y * 230.0 ) * sin( vp.y * 230.0 - vp.z * 230.0 );
          float weave = twill * 0.042;

          if ( vp.y < 0.115 ) {
            // Sneakers with crisp white midsole & subtle toe cap
            float sole = smoothstep( 0.036, 0.024, vp.y );
            zoneCol = mix( uViceShoeColor, vec3( 0.93, 0.92, 0.90 ), sole );
            vZoneRough = mix( 0.44, 0.72, sole );
          } else if ( vp.y < 0.89 && abs( vp.x ) < 0.23 ) {
            // Tailored denim / chino trousers + leather belt & buckle
            float belt = smoothstep( 0.85, 0.86, vp.y ) * smoothstep( 0.895, 0.885, vp.y );
            float buckle = belt * smoothstep( 0.038, 0.022, abs( vp.x ) ) * step( 0.04, vp.z );
            float seam = smoothstep( 0.014, 0.0, abs( abs( vp.x ) - 0.115 ) ) * 0.055;
            vec3 denimCol = uVicePantsColor + weave * 0.9 - seam;
            zoneCol = mix( denimCol, vec3( 0.07, 0.055, 0.045 ), belt );
            zoneCol = mix( zoneCol, vec3( 0.78, 0.66, 0.42 ), buckle );
            vZoneRough = mix( 0.86, 0.34, belt );
            vZoneCloth = 1.0 - belt;
          } else if ( abs( vp.x ) > 0.21 && vp.y > 0.55 && vp.y < 1.56 ) {
            // Handles both T-pose (elbow around |x|=0.46) and A-pose (elbow around y=1.13)
            float sleeveT = smoothstep( 0.50, 0.43, abs( vp.x ) );
            float sleeveA = smoothstep( 1.09, 1.16, vp.y );
            float sleeve = sleeveT * sleeveA;
            zoneCol = mix( uViceSkinColor, uViceJacketColor + weave, sleeve );
            vZoneRough = mix( 0.46, 0.78, sleeve );
            vZoneSkin = 1.0 - sleeve;
            vZoneCloth = sleeve;
          } else if ( vp.y < 1.46 ) {
            // Open tailored jacket over crisp Vice shirt + V-neck skin collar
            float chestOpen = smoothstep( 0.105, 0.055, abs( vp.x ) ) * step( 0.0, vp.z );
            float lapel = smoothstep( 0.018, 0.0, abs( abs( vp.x ) - 0.085 ) ) * step( 0.0, vp.z ) * 0.06;
            float vNeck = step( 1.32, vp.y ) * smoothstep( 0.075, 0.03, abs( vp.x ) ) * step( 0.01, vp.z );
            vec3 torsoFabric = mix( uViceJacketColor + weave - lapel, uViceShirtColor + weave * 0.7, chestOpen );
            zoneCol = mix( torsoFabric, uViceSkinColor, vNeck );
            vZoneRough = mix( 0.78, 0.46, vNeck );
            vZoneSkin = vNeck;
            vZoneCloth = 1.0 - vNeck;
          } else {
            // Head, warm skin face/neck & sculpted dark hair cap/back/temples
            float crownHair = smoothstep( 1.665, 1.695, vp.y );
            float backHair = smoothstep( 1.53, 1.59, vp.y ) * smoothstep( 0.02, -0.045, vp.z );
            float templeHair = smoothstep( 1.61, 1.65, vp.y ) * smoothstep( 0.05, 0.075, abs( vp.x ) ) * smoothstep( 0.05, 0.0, vp.z );
            float hairMask = clamp( crownHair + backHair + templeHair, 0.0, 1.0 );
            zoneCol = mix( uViceSkinColor, uViceHairColor, hairMask );
            vZoneRough = mix( 0.46, 0.40, hairMask );
            vZoneSkin = 1.0 - hairMask;
            vZoneHair = hairMask;
          }

          float torsoAO = smoothstep( 0.92, 1.35, vp.y ) * 0.08 + 0.92;
          diffuseColor.rgb = zoneCol * mix( 1.0, torsoAO, vZoneCloth );`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = vZoneRough;`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
          metalnessFactor = 0.0;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if ( vZoneCloth > 0.5 ) {
            vec3 weaveGrad = vec3(
              cos( vViceBindPos.x * 230.0 + vViceBindPos.y * 230.0 ),
              cos( vViceBindPos.y * 230.0 - vViceBindPos.z * 230.0 ),
              0.0
            );
            normal = normalize( normal + weaveGrad * 0.055 );
          }`
        );
    }

    frag = frag.replace(
      anchor,
      `{
        vec3 rimViewDir = normalize( vViewPosition );
        float rimFresnel = pow( 1.0 - saturate( dot( normal, rimViewDir ) ), uRimPower );
        vec3 rimWorldNormal = inverseTransformDirection( normal, viewMatrix );
        float rimSunSide = saturate( dot( rimWorldNormal, uRimSunDirection ) * 0.5 + 0.5 );
        vec3 rimTint = uRimWarmColor * uRimWarmIntensity * rimSunSide * rimSunSide
          + uRimCoolColor * uRimCoolIntensity * ( 1.0 - rimSunSide ) * ( 1.0 - rimSunSide );
        float rimSkyMask = smoothstep( -0.85, 0.1, rimWorldNormal.y );
        vec3 rimAlbedo = mix( vec3( 1.0 ), diffuseColor.rgb, 0.35 );
        outgoingLight += rimTint * rimAlbedo * ( rimFresnel * rimSkyMask * uRimStrength );

        // Warm subsurface wrap-diffuse for skin
        float isSkinMask = ${street ? 'vZoneSkin' : '( uSurfaceType > 0.5 && uSurfaceType < 1.5 ? 1.0 : 0.0 )'};
        if ( isSkinMask > 0.01 ) {
          float sssWrap = saturate( ( dot( rimWorldNormal, uRimSunDirection ) + 0.48 ) / 1.48 );
          float sssRim = pow( 1.0 - saturate( dot( normal, rimViewDir ) ), 2.2 );
          outgoingLight += diffuseColor.rgb * vec3( 0.44, 0.16, 0.08 ) * ( ( sssWrap * 0.58 + sssRim * 0.25 ) * isSkinMask );
        }

        // Anisotropic strand-shifted highlight for hair
        float isHairMask = ${street ? 'vZoneHair' : '( uSurfaceType > 1.5 && uSurfaceType < 2.5 ? 1.0 : 0.0 )'};
        if ( isHairMask > 0.01 ) {
          vec3 halfVec = normalize( uRimSunDirection + normalize( inverseTransformDirection( rimViewDir, viewMatrix ) ) );
          float strandShift = saturate( 1.0 - abs( rimWorldNormal.y * 0.85 - halfVec.y * 0.85 ) );
          float anisoSpec = pow( strandShift, 18.0 ) * saturate( rimWorldNormal.y * 0.5 + 0.65 );
          outgoingLight += vec3( 0.48, 0.28, 0.18 ) * ( anisoSpec * 0.35 * isHairMask );
        }

        // Crisp glossy catchlight for eyes
        if ( uSurfaceType > 2.5 ) {
          vec3 eyeHalf = normalize( normalize( viewMatrix[2].xyz ) * 0.3 + rimViewDir );
          float catchlight = pow( saturate( dot( normal, eyeHalf ) ), 64.0 );
          outgoingLight += vec3( 1.0, 0.96, 0.92 ) * ( catchlight * 0.85 );
        }
      }
      ${anchor}`
    );

    shader.fragmentShader = frag;
  };

  material.customProgramCacheKey = () => (street ? 'vice-streetwear-v3' : 'vice-char-pbr-v3');
  material.needsUpdate = true;
  return material;
}

function classifySurface(materialName = '', meshName = '') {
  const rules = [
    ['joint', /^joints?$/],
    ['hair', /^(hair\w*|(eye)?brows?|(eye)?lash(es)?|beard|mustache|moustache)$/],
    ['eye', /^(eyes?|eyeballs?|cornea|iris|visor|glass(es)?|lens)$/],
    ['skin', /^(skin|face|head|hands?|flesh)$/],
    ['fabric', /^(cloth(es|ing)?|fabric|shirt|tshirt|pants?|jeans|shorts|dress|skirt|jacket|coat|hoodie|vest|suit|top|bottom|shoes?|sneakers?|boots?|socks?|hat|cap)$/],
  ];
  for (const name of [materialName, meshName]) {
    const tokens = String(name)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
    for (const [surface, regex] of rules) {
      if (tokens.some((t) => regex.test(t))) return surface;
    }
  }
  return 'mixed';
}

function upgradeToPhysicalMaterial(srcMat, { isCharacter = true, colorTint = null, meshName = '' } = {}) {
  if (!srcMat) return srcMat;

  let phys;
  if (srcMat.isMeshPhysicalMaterial) {
    phys = srcMat.clone();
  } else {
    phys = new THREE.MeshPhysicalMaterial({
      name: srcMat.name,
      color: srcMat.color ? srcMat.color.clone() : new THREE.Color(0xffffff),
      map: srcMat.map || null,
      normalMap: srcMat.normalMap || null,
      normalScale: srcMat.normalScale ? srcMat.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: srcMat.roughnessMap || null,
      roughness: srcMat.roughness !== undefined ? srcMat.roughness : 0.62,
      metalnessMap: srcMat.metalnessMap || null,
      metalness: srcMat.metalness !== undefined ? srcMat.metalness : 0.04,
      emissive: srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color(0x000000),
      emissiveMap: srcMat.emissiveMap || null,
      emissiveIntensity: srcMat.emissiveIntensity ?? 1.0,
      aoMap: srcMat.aoMap || null,
      aoMapIntensity: srcMat.aoMapIntensity ?? 1.0,
      alphaMap: srcMat.alphaMap || null,
      transparent: Boolean(srcMat.transparent),
      opacity: srcMat.opacity ?? 1.0,
      alphaTest: srcMat.alphaTest ?? 0,
      side: srcMat.side ?? THREE.FrontSide,
      depthWrite: srcMat.depthWrite ?? true,
      vertexColors: Boolean(srcMat.vertexColors),
      flatShading: Boolean(srcMat.flatShading),
    });
  }
  phys.envMapIntensity = isCharacter ? 1.15 : 1.3;

  const surface = isCharacter ? classifySurface(srcMat.name, meshName) : 'prop';
  const rim = { strength: 1.0, power: 3.2 };
  let surfaceType = 0.0;

  if (surface === 'eye' || (surface === 'prop' && /visor|glass|eye/i.test(srcMat.name || ''))) {
    surfaceType = 3.0;
    phys.roughness = 0.04;
    phys.metalness = 0.12;
    phys.clearcoat = 1.0;
    phys.clearcoatRoughness = 0.02;
    phys.ior = 1.45;
    phys.envMapIntensity = 2.4;
    rim.strength = 0.2;
  } else if (surface === 'joint') {
    phys.roughness = 0.65;
    phys.metalness = 0.0;
    phys.sheen = 0.35;
    rim.strength = 0.7;
  } else if (surface === 'skin') {
    surfaceType = 1.0;
    phys.roughness = 0.46;
    phys.roughnessMap = null;
    phys.metalness = 0.0;
    phys.metalnessMap = null;
    if (!phys.map && phys.color.r > 0.85 && phys.color.g > 0.85 && phys.color.b > 0.85) {
      phys.color.set('#cb8b64');
    }
    phys.sheen = 0.12;
    phys.sheenColor = new THREE.Color('#ff8e66');
    phys.clearcoat = 0.04;
    phys.clearcoatRoughness = 0.55;
    rim.strength = 0.82;
    rim.power = 3.0;
  } else if (surface === 'hair') {
    surfaceType = 2.0;
    phys.roughness = 0.42;
    phys.metalness = 0.02;
    phys.sheen = 0.32;
    phys.sheenRoughness = 0.38;
    phys.sheenColor = new THREE.Color('#e09068');
    rim.strength = 1.15;
    rim.power = 2.7;
  } else if (surface === 'fabric' || surface === 'mixed') {
    surfaceType = 0.0;
    if (!phys.roughnessMap) phys.roughness = surface === 'fabric' ? 0.82 : 0.68;
    phys.metalness = 0.0;
    phys.metalnessMap = null;
    phys.sheen = 0.45;
    phys.sheenRoughness = 0.64;
    phys.sheenColor = new THREE.Color('#ffd6c9');
    phys.clearcoat = 0.0;
    if (!phys.normalMap) {
      phys.normalMap = getSharedFabricNormalMap();
      phys.normalScale.set(0.32, 0.32);
    }
  }

  if (colorTint) {
    phys.color.copy(colorTint);
  }

  phys.userData.viceRim = rim;
  phys.userData.viceSurfaceType = surfaceType;
  if (isCharacter) applyCharacterShaders(phys);

  phys.needsUpdate = true;
  return phys;
}

/**
 * Applies multi-zone Vice City streetwear PBR styling onto human/mannequin donor rigs
 * (such as Xbot.glb or npc_pedestrian) and attaches sleek Wayfarer sunglasses to Marcus.
 */
function applyViceStreetwear(rig, style) {
  const presets = {
    marcus_vice: {
      skinColor: new THREE.Color('#c88860'),
      jacketColor: new THREE.Color('#187b8c'),
      shirtColor: new THREE.Color('#f2ece4'),
      pantsColor: new THREE.Color('#1d2638'),
      shoeColor: new THREE.Color('#e8e2da'),
      hairColor: new THREE.Color('#16110f'),
    },
    pedestrian_vice: {
      skinColor: new THREE.Color('#d29a72'),
      jacketColor: new THREE.Color('#e86b8b'),
      shirtColor: new THREE.Color('#f4ece2'),
      pantsColor: new THREE.Color('#2e3342'),
      shoeColor: new THREE.Color('#ded8d0'),
      hairColor: new THREE.Color('#231814'),
    },
  };

  const palette = presets[style] || presets.marcus_vice;

  rig.pivot.updateMatrixWorld(true);
  const invPivot = new THREE.Matrix4().copy(rig.pivot.matrixWorld).invert();

  rig.model.traverse((obj) => {
    if (!(obj.isMesh || obj.isSkinnedMesh)) return;
    const bindToPivot = new THREE.Matrix4().multiplyMatrices(invPivot, obj.matrixWorld);

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((m) => {
      const mat = m.clone();
      mat.roughness = 0.78;
      mat.metalness = 0.0;
      mat.sheen = 0.45;
      mat.sheenRoughness = 0.65;
      mat.sheenColor = new THREE.Color('#ffd6c9');
      mat.userData.viceRim = { strength: 0.85, power: 3.1 };
      mat.userData.viceSurfaceType = 0.0;
      mat.userData.viceStreetwear = {
        bindToPivot,
        skinColor: palette.skinColor.clone(),
        jacketColor: palette.jacketColor.clone(),
        shirtColor: palette.shirtColor.clone(),
        pantsColor: palette.pantsColor.clone(),
        shoeColor: palette.shoeColor.clone(),
        hairColor: palette.hairColor.clone(),
      };
      applyCharacterShaders(mat);
      return mat;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });

  if (style === 'marcus_vice' && rig.boneMap.head && !rig.boneMap.head.getObjectByName('MarcusSunglasses')) {
    const headBone = rig.boneMap.head;
    const scaleInv = 1 / Math.max(0.01, rig.scale);
    headBone.updateWorldMatrix(true, false);
    const headWorldQ = new THREE.Quaternion();
    headBone.getWorldQuaternion(headWorldQ);
    const invHeadWorldQ = headWorldQ.clone().invert();

    const shades = new THREE.Group();
    shades.name = 'MarcusSunglasses';
    shades.quaternion.copy(invHeadWorldQ);

    const frameMat = new THREE.MeshStandardMaterial({ color: '#141418', roughness: 0.25, metalness: 0.65 });
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: '#0d0f18',
      roughness: 0.05,
      metalness: 0.35,
      clearcoat: 1.0,
      envMapIntensity: 2.0,
    });

    const lensGeo = new THREE.BoxGeometry(0.056 * scaleInv, 0.03 * scaleInv, 0.012 * scaleInv);
    const leftLens = new THREE.Mesh(lensGeo, lensMat);
    leftLens.position.set(0.034 * scaleInv, 0.032 * scaleInv, 0.098 * scaleInv);
    const rightLens = new THREE.Mesh(lensGeo, lensMat);
    rightLens.position.set(-0.034 * scaleInv, 0.032 * scaleInv, 0.098 * scaleInv);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.14 * scaleInv, 0.01 * scaleInv, 0.014 * scaleInv), frameMat);
    bridge.position.set(0, 0.041 * scaleInv, 0.097 * scaleInv);
    shades.add(leftLens, rightLens, bridge);
    headBone.add(shades);
  }
}

function classifyClips(clips = []) {
  const mapped = {};
  for (const clip of clips) {
    const cleanName = clip.name || '';
    for (const [state, regex] of Object.entries(CLIP_ALIASES)) {
      if (!mapped[state] && regex.test(cleanName)) {
        mapped[state] = clip;
      }
    }
  }
  return mapped;
}

function baseYFrom(track) {
  return track.values[1] ?? 0;
}

function lockHorizontalRootMotion(clip, hipBoneName) {
  if (!clip) return clip;
  const hipPattern = hipBoneName
    ? new RegExp(`${hipBoneName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.position$`, 'i')
    : /(hips?|pelvis)\.position$/i;

  for (const track of clip.tracks) {
    if (hipPattern.test(track.name) && track.values.length >= 3) {
      const baseX = track.values[0];
      const baseZ = track.values[2];
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < track.values.length; i += 3) {
        const vy = track.values[i + 1], vz = track.values[i + 2];
        if (vy < minY) minY = vy; if (vy > maxY) maxY = vy;
        if (vz < minZ) minZ = vz; if (vz > maxZ) maxZ = vz;
      }
      const rangeY = maxY - minY;
      const rangeZ = maxZ - minZ;
      if (rangeZ > rangeY * 1.5 && Math.abs(baseZ) < Math.abs(baseYFrom(track)) * 0.5) {
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 2] = baseZ;
        }
      } else if (rangeY > rangeZ * 1.5 && Math.abs(baseZ) > Math.abs(baseYFrom(track)) * 2.0) {
        const baseY = track.values[1];
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 1] = baseY;
        }
      } else {
        for (let i = 0; i < track.values.length; i += 3) {
          track.values[i] = baseX;
          track.values[i + 2] = baseZ;
        }
      }
    }
  }
  return clip;
}

function normalizeCharacterGroup(model, targetHeight = TARGET_HEIGHT, facingYawOffset = 0) {
  const pivot = new THREE.Group();
  const offsetGroup = new THREE.Group();
  offsetGroup.rotation.y = facingYawOffset;
  offsetGroup.add(model);
  pivot.add(offsetGroup);

  pivot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(offsetGroup);
  const size = new THREE.Vector3();
  box.getSize(size);

  const scale = size.y > 0.01 ? targetHeight / size.y : 1;
  offsetGroup.scale.setScalar(scale);
  pivot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(offsetGroup);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  offsetGroup.position.set(
    -scaledCenter.x,
    -scaledBox.min.y,
    -scaledCenter.z
  );
  pivot.updateMatrixWorld(true);

  return { pivot, scale, rawHeight: size.y };
}

export function retargetMissingClips(targetRig, donorRig, statesNeeded = ['idle', 'walk', 'run']) {
  const retargeted = {};
  const targetSkinned = targetRig.primarySkinnedMesh;
  const donorSkinned = donorRig.primarySkinnedMesh;

  if (!targetSkinned?.skeleton || !donorSkinned?.skeleton) {
    return retargeted;
  }

  const donorClone = SkeletonUtils.clone(donorRig.model);
  const targetClone = SkeletonUtils.clone(targetRig.model);

  const donorBonesByName = new Map();
  const donorBonesByNorm = new Map();
  donorClone.traverse((n) => {
    if (n.isBone) {
      donorBonesByName.set(n.name, n);
      donorBonesByNorm.set(normalizeBoneKey(n.name).toLowerCase(), n);
    }
  });

  const targetBones = [];
  targetClone.traverse((n) => {
    if (n.isBone) targetBones.push(n);
  });

  const boneDepth = (b) => {
    let d = 0;
    let cur = b.parent;
    while (cur) { d++; cur = cur.parent; }
    return d;
  };
  targetBones.sort((a, b) => boneDepth(a) - boneDepth(b));

  const pairs = [];
  const namesMap = {};
  for (const tBone of targetBones) {
    let dBone = donorBonesByName.get(tBone.name);
    if (!dBone) dBone = donorBonesByNorm.get(normalizeBoneKey(tBone.name).toLowerCase());
    if (!dBone) {
      for (const [semantic, origTBone] of Object.entries(targetRig.boneMap)) {
        if (origTBone?.name === tBone.name && donorRig.boneMap[semantic]) {
          dBone = donorBonesByName.get(donorRig.boneMap[semantic].name);
          break;
        }
      }
    }
    if (dBone) {
      pairs.push({ tBone, dBone });
      namesMap[tBone.name] = dBone.name;
    }
  }

  if (pairs.length < 10) {
    return retargeted;
  }

  const dWrap = new THREE.Group();
  dWrap.rotation.y = donorRig.facingYawOffset;
  dWrap.add(donorClone);
  const tWrap = new THREE.Group();
  tWrap.rotation.y = targetRig.facingYawOffset;
  tWrap.add(targetClone);

  const findSkinned = (obj) => {
    let found = null;
    obj.traverse((n) => { if (n.isSkinnedMesh && !found) found = n; });
    return found;
  };
  const dWorkSkinned = findSkinned(donorClone);
  const tWorkSkinned = findSkinned(targetClone);

  dWrap.updateMatrixWorld(true);
  tWrap.updateMatrixWorld(true);

  const restDeltaQ = new Map();
  const tmpDonorQ = new THREE.Quaternion();
  const tmpTargetQ = new THREE.Quaternion();
  const tmpParentQ = new THREE.Quaternion();
  const tmpNewWorldQ = new THREE.Quaternion();
  const tmpLocalQ = new THREE.Quaternion();

  for (const { tBone, dBone } of pairs) {
    dBone.getWorldQuaternion(tmpDonorQ);
    tBone.getWorldQuaternion(tmpTargetQ);
    restDeltaQ.set(tBone.name, tmpDonorQ.clone().invert().multiply(tmpTargetQ));
  }

  const targetHipName = targetRig.boneMap.hips?.name;
  const donorHipName = donorRig.boneMap.hips?.name;
  const tHipNode = targetHipName ? pairs.find((p) => p.tBone.name === targetHipName)?.tBone : null;
  const dHipNode = donorHipName ? pairs.find((p) => p.dBone.name === donorHipName)?.dBone : null;
  const tHipRestWorldPos = tHipNode ? tHipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const dHipRestWorldPos = dHipNode ? dHipNode.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const tHipParentWorldInv = new THREE.Matrix4();
  if (tHipNode?.parent) tHipParentWorldInv.copy(tHipNode.parent.matrixWorld).invert();
  const hipScale = dHipRestWorldPos.y > 0.01 ? tHipRestWorldPos.y / dHipRestWorldPos.y : 1;

  const donorMixer = new THREE.AnimationMixer(dWrap);
  const fps = 30;

  for (const state of statesNeeded) {
    if (targetRig.clips[state]) continue;
    const sourceClip = donorRig.clips[state];
    if (!sourceClip) continue;

    try {
      const duration = Math.max(0.1, sourceClip.duration);
      const frameCount = Math.max(2, Math.round(duration * fps) + 1);
      const dt = duration / (frameCount - 1);

      const times = new Float32Array(frameCount);
      const quatBuffers = new Map();
      for (const { tBone } of pairs) {
        quatBuffers.set(tBone.name, new Float32Array(frameCount * 4));
      }
      const hipPosBuf = tHipNode && dHipNode ? new Float32Array(frameCount * 3) : null;

      donorMixer.stopAllAction();
      const action = donorMixer.clipAction(sourceClip);
      action.reset();
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();

      const dHipPos = new THREE.Vector3();
      const mappedHipWorld = new THREE.Vector3();
      const localHip = new THREE.Vector3();

      for (let f = 0; f < frameCount; f++) {
        times[f] = f * dt;
        donorMixer.setTime(f === frameCount - 1 ? Math.max(0, duration - 1e-4) : times[f]);
        dWrap.updateMatrixWorld(true);

        for (const { tBone, dBone } of pairs) {
          dBone.getWorldQuaternion(tmpDonorQ);
          tmpNewWorldQ.copy(tmpDonorQ).multiply(restDeltaQ.get(tBone.name));

          if (tBone.parent) {
            tBone.parent.getWorldQuaternion(tmpParentQ);
            tmpLocalQ.copy(tmpParentQ).invert().multiply(tmpNewWorldQ);
          } else {
            tmpLocalQ.copy(tmpNewWorldQ);
          }
          tmpLocalQ.normalize();

          tBone.quaternion.copy(tmpLocalQ);
          tBone.updateMatrix();
          if (tBone.parent) {
            tBone.matrixWorld.multiplyMatrices(tBone.parent.matrixWorld, tBone.matrix);
          } else {
            tBone.matrixWorld.copy(tBone.matrix);
          }

          const buf = quatBuffers.get(tBone.name);
          const off = f * 4;
          buf[off] = tmpLocalQ.x;
          buf[off + 1] = tmpLocalQ.y;
          buf[off + 2] = tmpLocalQ.z;
          buf[off + 3] = tmpLocalQ.w;
        }

        if (hipPosBuf && tHipNode && dHipNode) {
          dHipNode.getWorldPosition(dHipPos);
          const bobY = (dHipPos.y - dHipRestWorldPos.y) * hipScale;
          mappedHipWorld.set(tHipRestWorldPos.x, tHipRestWorldPos.y + bobY, tHipRestWorldPos.z);
          if (tHipNode.parent) {
            localHip.copy(mappedHipWorld).applyMatrix4(tHipParentWorldInv);
          } else {
            localHip.copy(mappedHipWorld);
          }
          const hOff = f * 3;
          hipPosBuf[hOff] = localHip.x;
          hipPosBuf[hOff + 1] = localHip.y;
          hipPosBuf[hOff + 2] = localHip.z;
        }
      }

      const tracks = [];
      for (const { tBone } of pairs) {
        tracks.push(
          new THREE.QuaternionKeyframeTrack(`${tBone.name}.quaternion`, times, quatBuffers.get(tBone.name))
        );
      }
      if (hipPosBuf && tHipNode) {
        tracks.push(
          new THREE.VectorKeyframeTrack(`${tHipNode.name}.position`, times, hipPosBuf)
        );
      }

      const clip = new THREE.AnimationClip(state, duration, tracks);
      retargeted[state] = clip;
      targetRig.clips[state] = clip;
    } catch {
      try {
        const fbClip = SkeletonUtils.retargetClip(tWorkSkinned, dWorkSkinned, sourceClip, {
          hip: donorHipName || 'mixamorig:Hips',
          names: namesMap,
          scale: hipScale,
          preserveBoneMatrix: true,
          preserveBonePositions: true,
          fps: 30,
        });
        for (const tr of fbClip.tracks) {
          tr.name = tr.name.replace(/^\.bones\[([^\]]+)\]\./, '$1.');
        }
        fbClip.name = state;
        retargeted[state] = fbClip;
        targetRig.clips[state] = fbClip;
      } catch {
        // Ignore if donor bone set differs substantially
      }
    }
  }

  donorMixer.stopAllAction();
  donorMixer.uncacheRoot(dWrap);
  return retargeted;
}

/**
 * Loads a character GLB, normalizes height to 1.78m, automatically detects raw untextured
 * mannequin rigs (e.g. Xbot.glb) to apply tailored Rockstar PBR Vice City streetwear,
 * and builds semantic bone & clip maps.
 */
export async function loadCharacterRig(url, {
  name = url,
  targetHeight = TARGET_HEIGHT,
  facingYawOffset = 0,
  style = 'default',
  onProgress = null,
} = {}) {
  const loader = getSharedGLTFLoader();
  const gltf = await new Promise((resolve, reject) => {
    loader.load(url, resolve, onProgress, reject);
  });

  const model = gltf.scene;
  const skinnedMeshes = [];
  const upgraded = new Map();

  const upgrade = (mat, meshName) => {
    if (!mat) return mat;
    const key = `${mat.uuid}|${classifySurface(mat.name, meshName)}`;
    if (!upgraded.has(key)) {
      upgraded.set(key, upgradeToPhysicalMaterial(mat, { isCharacter: true, meshName }));
    }
    return upgraded.get(key);
  };

  model.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
        skinnedMeshes.push(obj);
      }
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => upgrade(m, obj.name));
      } else if (obj.material) {
        obj.material = upgrade(obj.material, obj.name);
      }
    }
  });

  const { pivot, scale, rawHeight } = normalizeCharacterGroup(model, targetHeight, facingYawOffset);
  const { boneMap, byName, byNormalized, primarySkinnedMesh } = buildSemanticBoneMap(model);
  const clips = classifyClips(gltf.animations || []);

  for (const [state, clip] of Object.entries(clips)) {
    const cloned = clip.clone();
    cloned.name = state;
    if (state === 'walk' || state === 'run' || state === 'idle') {
      lockHorizontalRootMotion(cloned, boneMap.hips?.name);
    }
    clips[state] = cloned;
  }

  const rig = {
    name,
    url,
    gltf,
    model,
    pivot,
    scale,
    rawHeight,
    facingYawOffset,
    skinnedMeshes,
    primarySkinnedMesh,
    boneMap,
    byName,
    byNormalized,
    clips,
    rawClips: gltf.animations || [],
    hasSkeleton: skinnedMeshes.length > 0 && Boolean(primarySkinnedMesh?.skeleton),
  };

  // Detect raw mannequin / untextured rigs (such as Xbot.glb) so Marcus & NPCs NEVER appear white/grey
  const hasAlbedoMap = skinnedMeshes.some((sm) => {
    const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
    return mats.some((m) => Boolean(m?.map));
  });
  const isMannequinMaterial = skinnedMeshes.some((sm) => {
    const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
    return mats.some((m) => /beta_surface|alpha_surface|mannequin|xbot|robot/i.test(m?.name || ''));
  });

  let resolvedStyle = style;
  if (resolvedStyle === 'default' && (!hasAlbedoMap || isMannequinMaterial || /xbot/i.test(url))) {
    resolvedStyle = /npc|ped|crowd/i.test(`${name} ${url}`) ? 'pedestrian_vice' : 'marcus_vice';
  }

  if (resolvedStyle === 'marcus_vice' || resolvedStyle === 'pedestrian_vice') {
    applyViceStreetwear(rig, resolvedStyle);
  }

  captureRigRestPose(pivot);
  return rig;
}

export async function loadVehicleGLB(url, { onProgress = null } = {}) {
  const loader = getSharedGLTFLoader();
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, onProgress, reject);
  });
}

/**
 * Clones a character rig and applies randomized wardrobe palettes (jacket, shirt, pants,
 * skinTone, hairColor) so every sidewalk NPC is visually distinct.
 */
export function cloneCharacterRig(baseRig, { colorTint = null, tintFilter = null } = {}) {
  const clonedModel = SkeletonUtils.clone(baseRig.model);
  const clonedMaterials = [];
  const paletteIndex = npcCloneCounter++;
  const wardrobe = NPC_WARDROBE_PALETTES[paletteIndex % NPC_WARDROBE_PALETTES.length];

  clonedModel.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats = mats.map((srcMat) => {
        if (!srcMat) return srcMat;
        const hasStreetShader = Boolean(srcMat.userData?.viceStreetwear);
        const shouldTint = colorTint && (!tintFilter || tintFilter(srcMat.name || '', obj.name || ''));
        const matCopy = srcMat.clone();

        if (srcMat.userData?.viceRim) {
          matCopy.userData.viceRim = { ...srcMat.userData.viceRim };
        }
        matCopy.userData.viceSurfaceType = srcMat.userData?.viceSurfaceType ?? 0.0;

        if (hasStreetShader) {
          const srcStreet = srcMat.userData.viceStreetwear;
          const jacketBase = new THREE.Color(wardrobe.jacket);
          if (shouldTint) jacketBase.lerp(colorTint, 0.35);
          matCopy.userData.viceStreetwear = {
            bindToPivot: srcStreet.bindToPivot,
            skinColor: new THREE.Color(wardrobe.skin),
            jacketColor: jacketBase,
            shirtColor: new THREE.Color(wardrobe.shirt),
            pantsColor: new THREE.Color(wardrobe.pants),
            shoeColor: new THREE.Color(wardrobe.shoe),
            hairColor: new THREE.Color(wardrobe.hair),
          };
        } else {
          const surface = classifySurface(matCopy.name || '', obj.name || '');
          if (surface === 'skin') {
            matCopy.color.lerp(new THREE.Color(wardrobe.skin), 0.38);
          } else if (surface === 'hair') {
            matCopy.color.set(wardrobe.hair);
          } else if (surface === 'fabric' || surface === 'mixed') {
            const targetCol = /pant|jean|short|skirt|bottom/i.test(`${matCopy.name} ${obj.name}`)
              ? new THREE.Color(wardrobe.pants)
              : new THREE.Color(wardrobe.jacket);
            if (shouldTint) targetCol.lerp(colorTint, 0.3);
            matCopy.color.lerp(targetCol, matCopy.map ? 0.55 : 0.88);
          }
        }

        applyCharacterShaders(matCopy);
        clonedMaterials.push(matCopy);
        return matCopy;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    }
  });

  const pivot = new THREE.Group();
  const offsetGroup = new THREE.Group();
  offsetGroup.rotation.y = baseRig.facingYawOffset;
  offsetGroup.scale.setScalar(baseRig.scale);
  offsetGroup.add(clonedModel);
  pivot.add(offsetGroup);

  const srcOffset = baseRig.pivot.children[0];
  if (srcOffset) {
    offsetGroup.position.copy(srcOffset.position);
  }

  captureRigRestPose(pivot);
  const { boneMap } = buildSemanticBoneMap(clonedModel);

  return {
    pivot,
    model: clonedModel,
    clips: baseRig.clips,
    boneMap,
    clonedMaterials,
    dispose() {
      for (const m of clonedMaterials) m.dispose();
    },
  };
}

/**
 * Soft separation steering so pedestrians step smoothly around on-foot protagonists
 * (0.75m separation radius) instead of walking straight through them.
 */
export function applyPlayerNpcSeparation(npcs, activePlayers, dt, minRadius = 0.75) {
  if (!npcs || !activePlayers || dt <= 0) return;
  const players = Array.isArray(activePlayers) ? activePlayers : [activePlayers];
  const steerRadius = minRadius + 0.55;

  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i];
    if (!npc?.pivot) continue;
    const np = npc.pivot.position;

    for (let j = 0; j < players.length; j++) {
      const pl = players[j];
      if (!pl?.pivot || pl.inVehicle) continue;
      const pp = pl.pivot.position;

      const dx = np.x - pp.x;
      const dz = np.z - pp.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < steerRadius * steerRadius && distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;

        // Tangential step-aside vector so pedestrians naturally sidestep around the player
        const sideSign = ((i % 2 === 0 ? 1 : -1) * (nx >= 0 ? 1 : -1)) || 1;
        const tx = -nz * sideSign;
        const tz = nx * sideSign;

        if (dist < minRadius) {
          const overlap = minRadius - dist;
          const push = Math.min(overlap, 3.2 * dt);
          np.x += nx * push + tx * push * 0.45;
          np.z += nz * push + tz * push * 0.45;
        } else {
          const steerWeight = (steerRadius - dist) / (steerRadius - minRadius);
          const sidestep = steerWeight * 1.45 * dt;
          np.x += (tx * 0.8 + nx * 0.35) * sidestep;
          np.z += (tz * 0.8 + nz * 0.35) * sidestep;
        }

        if (typeof npc.yaw === 'number') {
          const avoidYaw = Math.atan2(tx + nx * 0.4, tz + nz * 0.4);
          let diff = avoidYaw - npc.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          npc.yaw += diff * Math.min(1, dt * 3.5);
          npc.pivot.rotation.y = npc.yaw;
        }
      }
    }
  }
}

/**
 * Smooth AnimationMixer crossfade state machine for any rigged character.
 */
export class CharacterAnimator {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    this.activeState = null;
    this.activeAction = null;
    this.clips = clips;

    for (const [state, clip] of Object.entries(clips)) {
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.setLoop(THREE.LoopRepeat, Infinity);
      this.actions[state] = action;
    }

    const startState = this.actions.idle
      ? 'idle'
      : Object.keys(this.actions)[0] || null;
    if (startState) {
      this.play(startState, { fadeDuration: 0, timeScale: 1 });
    }
  }

  play(state, { fadeDuration = 0.22, timeScale = 1 } = {}) {
    const resolved = this.actions[state]
      ? state
      : state === 'run' && this.actions.walk
        ? 'walk'
        : this.actions.idle
          ? 'idle'
          : Object.keys(this.actions)[0];

    if (!resolved) return;
    const nextAction = this.actions[resolved];

    if (this.activeAction === nextAction) {
      nextAction.setEffectiveTimeScale(timeScale);
      return;
    }

    nextAction.reset();
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (this.activeAction && fadeDuration > 0) {
      nextAction.crossFadeFrom(this.activeAction, fadeDuration, false);
    }

    this.activeAction = nextAction;
    this.activeState = resolved;
  }

  randomizePhase() {
    if (this.activeAction && this.activeAction.getClip()) {
      this.activeAction.time = Math.random() * this.activeAction.getClip().duration;
    }
  }

  update(dt) {
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}