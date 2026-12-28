# External / AI-Generated `.glb` Mesh Override Slot

Drop any custom or AI-generated (e.g. Meshy, Tripo, Hunyuan3D, Blender artist sculpt) binary glTF mesh into:

```text
art_src/meshes/{faction}/{asset_id}.glb
```

For example:
- `art_src/meshes/romans/castle.glb` — overrides the parametric Roman Castle
- `art_src/meshes/romans/mill.glb` — overrides the parametric Roman Windmill
- `art_src/meshes/romans/woodcutter.glb` — overrides the Roman Woodcutter unit (or use `"customMesh"` in `pipeline/specs/...`)

## Conventions for Seamless Pipeline Integration
1. **Up Axis & Grounding:** Standard glTF `+Y` up (Blender imports as `+Z` up). The pipeline automatically grounds the mesh bounding-box bottom to `Z = 0` and scales it to fit `footprintTiles` (buildings) or unit height (`units`).
2. **Player Color Tagging:** Name any cloth/shield/banner material containing `player_color` or `tunic` (case-insensitive) to automatically route it through the neutral-gray beauty shader and the `PlayerMask` AOV pass for crisp 10-color runtime tinting.
3. **Optional Socket Empties:** Include Blender/glTF empty nodes named:
   - `socket_chimney_0`, `socket_chimney_1`, ...
   - `socket_fire_0`, ...
   - `socket_window_0`, ...
   - `socket_banner`
   - `socket_door`
   - `socket_mill_hub`
   - `socket_saw`
   - `socket_carry` (units)
   - `socket_mouth` (units)
4. **Rebuild:** Run `npm run asset:build -- romans/castle` (or click **Save & Re-render** in `?workbench=1`). The SHA-256 cache hashes the `.glb` automatically so only the overridden asset re-renders!

See [../../docs/ASSET_PIPELINE.md](../../docs/ASSET_PIPELINE.md) for the complete Studio Pipeline v4 and Browser Workbench documentation.

