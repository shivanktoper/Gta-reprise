/**
 * Shared spatial layout constants for the 250 m x 250 m Ocean Drive slice.
 * All world, physics, player, crowd, and vehicle modules read from here.
 */
export const WORLD = {
  size: 250,
  halfSize: 125,

  // Ocean Drive (North-South along Z axis)
  roadHalfWidth: 9.5, // 19 m total (4 lanes + parking shoulders)
  roadWidth: 19,
  laneWidth: 3.8,
  curbHeight: 0.16,

  // Sidewalks
  westSidewalkInnerX: -9.5,
  westSidewalkOuterX: -16.8,
  eastSidewalkInnerX: 9.5,
  eastSidewalkOuterX: 16.8,

  // West Hotel row
  hotelFrontX: -16.8,
  hotelBackX: -44,

  // East coastal zones
  parkInnerX: 16.8,
  parkOuterX: 34,
  boardwalkInnerX: 34,
  boardwalkOuterX: 43.5,
  boardwalkY: 0.28,
  beachInnerX: 43.5,
  beachShoreline: 85.0,
  waterlineX: 88,

  // Playable bounds (invisible safety perimeter inside 250x250 block)
  bounds: {
    minX: -16.2, // Hotel facades start at -16.8
    maxX: 54,    // Beach shoreline edge
    minZ: -116,
    maxZ: 116,
  },

  // Crosswalk center Z coordinates (with pedestrian wait zones at curbs)
  crosswalks: [
    { z: -56, halfWidth: 2.6, id: 'north' },
    { z: 0, halfWidth: 2.8, id: 'center' },
    { z: 56, halfWidth: 2.6, id: 'south' },
  ],

  // Cross streets running East-West (visual side alleys on the West side)
  sideStreetsZ: [-56, 56],
  sideStreetHalfWidth: 5.5,

  // Spawn positions
  spawns: {
    male: { x: -12.2, y: 0.16, z: 20.5, yaw: Math.PI }, // Facing north down Ocean Dr toward supercar & neon strip
    female: { x: 13.0, y: 0.16, z: -24.5, yaw: -0.65 }, // East promenade facing west toward glowing Art Deco strip
    supercar: { x: -3.2, y: 0.72, z: 9.5, yaw: 0 }, // Facing north (-Z) down Ocean Drive toward sunset horizon
  },

  // Deterministic sidewalk loops for NPC crowd
  westWalkX: -13.1,
  eastWalkX: 12.9,
  boardwalkWalkX: 38.8,
};
