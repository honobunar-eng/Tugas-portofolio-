// ---- surfaces for the home (Poly Haven CC0 textures; everything else is plain painted colour)
const SURF = {
  floorWood: pbr('brown_planks_03', [3.2, 2.4], { normal: 0.5, side: THREE.DoubleSide }),
  floorWood2: pbr('brown_planks_03', [2.6, 2.0], { normal: 0.5, side: THREE.DoubleSide }),
  tiles: pbr('brown_floor_tiles', [4.2, 3.0], { normal: 0.5, side: THREE.DoubleSide }),
  wallBlue: pbr('blue_plaster_wall', [1, 1], { normal: 0.25, side: THREE.DoubleSide }),
  wallBeige: pbr('beige_wall_001', [1, 1], { normal: 0.25, side: THREE.DoubleSide }),
  darkWood: pbr('dark_wood', [1, 1], { normal: 0.4 }),
};
