# Ocean Drive Roaming Slice — Master Architecture

## Goal and hard content rules

Build a dense, playable 250 m × 250 m coastal Miami block in Three.js with WebGL2, Vite, and Cannon-es. The target is a polished roaming slice with a clear third-person protagonist, ambient pedestrian life, and one drivable sports car.

**Character and vehicle rule:** every playable character, NPC, and vehicle is a real `.glb` mesh. Characters must be skinned and use skeletal animation; vehicles must be authored meshes with smooth shading and PBR materials. Do not create block, capsule, Roblox-like, or other primitive stand-ins for these entities. If an asset is absent or fails to load, show a clear loading/error state and retry or use another downloaded GLB. Primitives may be used only for non-character/non-vehicle collision shapes and simple hidden physics proxies.

## Proposed project layout

```text
Gta-reprise/
├── PLAN.md
├── index.html
├── package.json
├── .env                         # local only; never commit API tokens
├── scripts/
│   └── fetch-assets.mjs
├── public/
│   └── assets/
│       ├── manifest.json        # generated provenance and license metadata
│       ├── characters/
│       │   ├── protagonist_male.glb
│       │   ├── protagonist_female.glb
│       │   └── npc_pedestrian.glb
│       └── vehicles/
│           └── supercar.glb
└── src/
    ├── main.js
    ├── characters/
    │   ├── AutoRigLoader.js
    │   ├── PlayerController.js
    │   └── CrowdManager.js
    ├── vehicles/
    │   └── VehiclePhysics.js
    ├── world/
    │   └── CityBuilder.js
    └── graphics/
        └── AtmospherePipeline.js
```

## Runtime modules

### `src/main.js`

- Create a WebGL2 renderer, fail with a readable compatibility message if WebGL2 is unavailable, and enable physically correct lighting, shadow maps, and the chosen tone-mapping pipeline.
- Use `THREE.Clock` or `performance.now()` to compute frame delta, clamp large deltas after tab suspension, and run a fixed-step Cannon-es accumulator (for example 1/60 s, capped substeps) separate from render interpolation.
- Resize renderer, camera, and post-processing targets on viewport changes. Keep render work allocation-free in the hot path; update crowd LOD/visibility and expensive shadows at controlled rates.
- Own initialization, scene update order, pause/resume, and disposal. Suggested order: input → player/vehicle → fixed physics → crowd → world animation → atmosphere → render.

### `src/characters/AutoRigLoader.js`

- Load GLBs through `GLTFLoader`; preserve their skinned meshes, materials, and skeletons. Measure the world-space bounding box and normalize character height to 1.78 m while retaining proportions and correcting the model’s ground origin.
- Build a case-insensitive bone/clip mapper using regex aliases for hips/pelvis, spine, neck/head, upper/lower arms, hands, upper/lower legs, and feet. Expose a stable semantic bone map rather than requiring each asset to use the same naming convention.
- Create an `AnimationMixer` per cloned actor and map available clips to idle, walk, run, turn, and relevant action states by normalized clip names and track targets. Blend with cross-fades; never snap between locomotion clips.
- When a source has a compatible skeleton but no usable clips, permit a `SkeletonUtils.retargetClip` fallback from a separately loaded licensed animation rig. Validate skeleton compatibility and provide a neutral bind-pose fallback with a visible asset diagnostic if retargeting cannot work. `retargetClip` is not a motion generator and cannot create animation from a static mesh alone.
- Clone animated assets with `SkeletonUtils.clone()` and dispose unique GPU resources when an actor leaves the scene.

### `src/characters/PlayerController.js`

- Support two separately loaded protagonist GLBs and seamless Tab switching. Preserve each protagonist’s position, heading, velocity, health/state, and active animation state; transfer camera focus smoothly.
- Implement shoulder-relative camera yaw/pitch, a damped spring arm, and a raycast from target to desired camera position to pull the camera forward around walls. Smooth obstruction recovery to avoid camera popping.
- Use acceleration, braking, turn-rate limits, grounded movement, and controlled air steering for believable inertia. Drive the animation state from speed, direction, and grounded state.
- Resolve input centrally and ignore movement while text/UI controls own focus. Keep keyboard bindings configurable.

### `src/characters/CrowdManager.js`

- Populate at least 15 independently animated skeletal NPCs from GLB clones, each with its own mixer, deterministic seed, route state, and lightweight update budget.
- Route pedestrians along sidewalk waypoint loops. Add crosswalk wait/permission state and proximity avoidance with steering offsets and minimum separation; avoid a full pairwise check by using a spatial grid.
- Use distance-based animation/update throttling and optional mesh LODs. Crowd models remain GLB skinned meshes at every visible LOD; never replace them with primitive figures.

### `src/world/CityBuilder.js`

- Lay out the 250 m × 250 m block around a readable Ocean Drive axis: four-lane wet asphalt, sidewalks, crosswalks, boardwalk, beach edge, Art Deco hotel fronts, and service alleys.
- Use instancing for repeated lamps, bollards, facade details, and palm placements. Use authored or procedurally assembled smooth geometry with PBR materials for architecture; use real textured assets where available.
- Add palm meshes with subtle wind motion, streetlamps, hotel signage/neon, lane markings, curb ramps, and collision surfaces. Keep collision geometry simplified and separate from visuals.
- Wet-road appearance comes from roughness/normal response and reflected lighting, not a mirror-like flat color. Provide quality tiers for shadows, reflections, and foliage.

### `src/vehicles/VehiclePhysics.js`

- Load the car as a detailed GLB and use a Cannon-es raycast vehicle with a chassis body and four wheel contact points. Hidden physics shapes are allowed; the visible car must remain the GLB mesh.
- Tune suspension, friction, steering, braking, and engine force for responsive arcade-realistic handling. Interpolate the render chassis and spin/steer wheel meshes from wheel transforms.
- Add clearcoat metallic paint where supported by the asset/material pipeline, plus functioning headlight and brake-light emissive states. Preserve the author’s PBR maps and avoid replacing a detailed mesh with a primitive.
- Implement `F` enter/exit as an explicit state machine (on foot → entering → driving → exiting → on foot), with proximity checks, input handoff, and safe exit placement.

### `src/graphics/AtmospherePipeline.js`

- Configure ACES Filmic tone mapping, exposure, color management, and a sunset palette with distance fog. Use an HDRI or procedural sky and generate PMREM environment reflections.
- Apply selective bloom only to emissive neon, lamps, and headlights through a layer/mask or equivalent isolated pass. Keep bloom thresholds controlled so the full scene does not glow.
- Make post-processing and environment resolution scalable. Dispose PMREM and render targets on teardown or quality changes.

## Asset acquisition and startup

Run `node scripts/fetch-assets.mjs` before `npm run dev`. The script supports authenticated Sketchfab search/download when `SKETCHFAB_API_TOKEN` is set, then falls back per missing role to public Three.js example GLBs. It writes `public/assets/manifest.json` containing source URL, chosen title/UID, license/attribution when available, retrieval time, and fallback status. Review asset licenses and attribution requirements before distribution; a public URL does not by itself grant unrestricted commercial use.

Default fallback mappings are `Michelle.glb` → female protagonist, `Soldier.glb` → male protagonist, `Xbot.glb` → pedestrian, and `ferrari.glb` → vehicle. These are articulated/sample meshes suitable for bootstrapping and integration, not a claim that the scene is already hyper-realistic. Replace them with appropriately licensed high-detail assets for the visual target. The loader must never silently substitute primitive geometry.

## Implementation sequence

1. Establish Vite, Three.js, Cannon-es, input, WebGL2 capability handling, and the asset fetch command.
2. Validate GLB provenance, loading, scale, skeleton mapping, animation cross-fades, and protagonist switching in a small test scene.
3. Build block layout and collision surfaces, then add player movement and spring-arm collision.
4. Add raycast car physics and enter/exit handoff.
5. Add waypoint crowd, crosswalk logic, and avoidance.
6. Add lighting, PMREM, fog, selective bloom, and quality tiers; profile the 250 m block and tune budgets.

## Acceptance checks

- All visible playable characters, NPCs, and vehicles originate from GLB meshes; characters have working skeletons and animation mixers.
- Both protagonists can be switched with Tab without resetting world state; F transitions safely between walking and driving.
- NPCs follow sidewalk routes, wait at crosswalks, and respond to nearby actors without overlapping indefinitely.
- The block spans 250 m × 250 m and contains the four-lane coast road, hotels, palms, lamps, and boardwalk.
- The render loop clamps frame delta, physics uses bounded fixed substeps, camera collision is stable, and the scene remains usable after resize/tab resume.
- Missing or invalid assets produce a clear diagnostic and never introduce forbidden primitive stand-ins.
