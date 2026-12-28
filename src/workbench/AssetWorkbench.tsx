/**
 * Studio Asset Pipeline v4 — Interactive Browser Asset Workbench (`/workbench` or `?workbench=1`)
 *
 * Allows instant visual inspection, Before/After comparison, 10-player-color
 * testing, live construction stage scrubbing, parameter editing, QA metrics,
 * and one-click Save & Incremental Blender Re-render with hot-reload.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import { PLAYER_COLORS, PLAYER_COLOR_IDS, type SpriteBuildingNation } from '../app/AssetManifest';
import {
  WorkbenchStage,
  type UnitActionName,
  type WorkbenchMode,
  type WorkbenchStageState,
} from './WorkbenchStage';
import './workbench.css';

interface CatalogItem {
  category: 'buildings' | 'units';
  faction: SpriteBuildingNation;
  id: string;
  target: string;
  key: string;
  sizeClass: string | null;
  hasCustomGlb: boolean;
  spec: Record<string, any>;
}

interface QaReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  shards: { name: string; bytes: number; w: number; h: number; frames: number }[];
  unitMetrics: Record<string, { footErrLogicalPx: number; walkHeightCV: number; tunicCoverage: number; borderClips: number }>;
}

interface CatalogPayload {
  buildings: CatalogItem[];
  units: CatalogItem[];
  materials: string[];
  qaReport: QaReport | null;
}

export function AssetWorkbench() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<WorkbenchStage | null>(null);

  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [selected, setSelected] = useState<CatalogItem | null>(null);
  const [draftSpec, setDraftSpec] = useState<Record<string, any> | null>(null);
  const [rawJson, setRawJson] = useState('');
  const [inspectorTab, setInspectorTab] = useState<'params' | 'json' | 'qa'>('params');

  const [mode, setMode] = useState<WorkbenchMode>('compare');
  const [action, setAction] = useState<UnitActionName>('walk');
  const [dir, setDir] = useState<WorkbenchStageState['dir']>('se');
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [constructionPct, setConstructionPct] = useState(100);
  const [producing, setProducing] = useState(true);
  const [showSockets, setShowSockets] = useState(true);
  const [colorId, setColorId] = useState(1);
  const [zoom, setZoom] = useState(() => (typeof window !== 'undefined' && window.innerWidth <= 860 ? 0.85 : 1.25));

  const [rebuilding, setRebuilding] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [logs, setLogs] = useState('');

  useEffect(() => {
    void fetch('/api/workbench/catalog')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: CatalogPayload) => {
        setCatalog(data);
        const first = data.buildings.find((b) => b.id === 'mill') ?? data.buildings[0] ?? data.units[0] ?? null;
        if (first) {
          setSelected(first);
          setDraftSpec(structuredClone(first.spec));
          setRawJson(JSON.stringify(first.spec, null, 2));
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        setStatusMsg(
          `Workbench API offline (${msg}) — in Docker set WORKBENCH_ENABLED=true in docker-compose.yml (or run npm run dev locally) to enable live editing & Blender rendering.`,
        );
      });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stage = new WorkbenchStage(
      {
        category: selected?.category ?? 'buildings',
        faction: selected?.faction ?? 'romans',
        id: selected?.id ?? 'mill',
        mode,
        action,
        dir,
        frame,
        playing,
        speed,
        constructionPct,
        producing,
        showSockets,
        colorId,
        zoom,
      },
      {
        onFrameTick: (f) => setFrame(f),
        onZoomChange: (z) => setZoom(z),
      },
    );
    stageRef.current = stage;
    void stage.mount(canvas);
    return () => {
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    stageRef.current?.setState({
      category: selected?.category ?? 'buildings',
      faction: selected?.faction ?? 'romans',
      id: selected?.id ?? 'mill',
      mode,
      action,
      dir,
      frame,
      playing,
      speed,
      constructionPct,
      producing,
      showSockets,
      colorId,
      zoom,
    });
  }, [selected, mode, action, dir, frame, playing, speed, constructionPct, producing, showSockets, colorId, zoom]);

  const selectItem = (item: CatalogItem) => {
    setSelected(item);
    setDraftSpec(structuredClone(item.spec));
    setRawJson(JSON.stringify(item.spec, null, 2));
    setFrame(0);
    setStatusMsg('');
    if (item.category === 'buildings' && (mode === 'turntable' || mode === 'colors10')) {
      setMode('compare');
    }
  };

  const updateParam = (section: string, key: string, value: number | string | boolean | null) => {
    if (!draftSpec) return;
    const next = structuredClone(draftSpec);
    if (!next[section]) next[section] = {};
    next[section][key] = value;
    setDraftSpec(next);
    setRawJson(JSON.stringify(next, null, 2));
  };

  const updateTop = (key: string, value: string | null) => {
    if (!draftSpec) return;
    const next = { ...draftSpec, [key]: value };
    setDraftSpec(next);
    setRawJson(JSON.stringify(next, null, 2));
  };

  const saveAndRebuild = async () => {
    if (!selected) return;
    setRebuilding(true);
    setStatusMsg(`Saving ${selected.target}...`);
    try {
      const payload = inspectorTab === 'json' ? JSON.parse(rawJson) : draftSpec;
      const saveRes = await fetch(`/api/workbench/spec/${selected.category}/${selected.faction}/${selected.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const saveJson = await saveRes.json();
      if (!saveRes.ok || !saveJson.ok) {
        setStatusMsg(`Save error: ${JSON.stringify(saveJson.errors ?? saveJson.error)}`);
        return;
      }

      setStatusMsg(`Rendering ${selected.target} via Blender 4.0...`);
      const rebRes = await fetch('/api/workbench/rebuild', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: selected.target, force: true }),
      });
      const rebJson = await rebRes.json();
      if (!rebRes.ok || !rebJson.ok) {
        setStatusMsg(`Rebuild error: ${rebJson.error}`);
        return;
      }
      setLogs(rebJson.logs ?? '');
      if (stageRef.current) {
        await stageRef.current.reloadFaction(selected.faction, rebJson.cacheBust ?? Date.now());
      }
      setCatalog((prev) => {
        if (!prev) return prev;
        const listKey = selected.category;
        return {
          ...prev,
          qaReport: rebJson.qa ?? prev.qaReport,
          [listKey]: prev[listKey].map((it) => (it.target === selected.target ? { ...it, spec: payload } : it)),
        };
      });
      setStatusMsg(`Done in ${(rebJson.durationMs / 1000).toFixed(1)}s (${rebJson.renderedAssets} rendered, ${rebJson.cacheHits} cached)`);
    } catch (err) {
      setStatusMsg(`Failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRebuilding(false);
    }
  };

  const runQaNow = async () => {
    setRebuilding(true);
    setStatusMsg('Running automated QA suite...');
    try {
      const res = await fetch('/api/workbench/qa', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatusMsg(`QA error: ${data.error ?? `HTTP ${res.status}`}`);
        return;
      }
      setLogs(data.logs ?? '');
      setCatalog((prev) => (prev ? { ...prev, qaReport: data.qa ?? prev.qaReport } : prev));
      setStatusMsg(data.qa?.ok ? 'QA PASS — All strict gates green' : `QA finished with ${data.qa?.errors?.length ?? 0} error(s)`);
    } catch (err) {
      setStatusMsg(`QA failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRebuilding(false);
    }
  };

  const exportJson = () => {
    if (!selected) return;
    try {
      const payload = inspectorTab === 'json' ? JSON.parse(rawJson) : draftSpec;
      const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selected.faction}_${selected.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Exported ${selected.faction}_${selected.id}.json`);
    } catch (err) {
      setStatusMsg(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const activeCategory = selected?.category ?? 'buildings';
  const maxFrames = activeCategory === 'units'
    ? (action === 'walk' ? 12 : action === 'work' ? 8 : action === 'death' ? 6 : 4)
    : 8;

  const qa = catalog?.qaReport;
  const uMetric = selected && qa?.unitMetrics?.[selected.key];

  return (
    <div class="wb-shell">
      <header class="wb-header">
        <div class="wb-title">
          <span>SCE Studio Asset Workbench v4</span>
          <span class="wb-badge">Blender 4.0 · @3x</span>
        </div>
        <div class="wb-modes">
          {(['single', 'compare', 'turntable', 'colors10', 'diorama'] as WorkbenchMode[]).map((m) => (
            <button
              key={m}
              class={`wb-btn ${mode === m ? 'active' : ''}`}
              onClick={() => setMode(m)}
              disabled={activeCategory === 'buildings' && (m === 'turntable' || m === 'colors10')}
            >
              {m === 'single' ? 'Single' : m === 'compare' ? 'Before / After' : m === 'turntable' ? '8-Dir' : m === 'colors10' ? '10 Colors' : 'Diorama'}
            </button>
          ))}
        </div>
        <div class="wb-modes">
          <a href="/" class="wb-btn" style={{ textDecoration: 'none' }}>Back to Game</a>
        </div>
      </header>

      <aside class="wb-sidebar">
        <div class="wb-section-title">Buildings ({catalog?.buildings.length ?? 0})</div>
        {(catalog?.buildings ?? []).map((b) => (
          <button
            key={b.key}
            class={`wb-item ${selected?.key === b.key ? 'selected' : ''}`}
            onClick={() => selectItem(b)}
          >
            <span>{b.id}</span>
            <span style={{ fontSize: 10, color: '#9ca88f' }}>{b.sizeClass}{b.hasCustomGlb ? ' · GLB' : ''}</span>
          </button>
        ))}

        <div class="wb-section-title">Units ({catalog?.units.length ?? 0})</div>
        {(catalog?.units ?? []).map((u) => (
          <button
            key={u.key}
            class={`wb-item ${selected?.key === u.key ? 'selected' : ''}`}
            onClick={() => selectItem(u)}
          >
            <span>{u.id}</span>
            <span style={{ fontSize: 10, color: '#9ca88f' }}>{u.hasCustomGlb ? 'GLB' : 'rig'}</span>
          </button>
        ))}
      </aside>

      <main class="wb-stage-wrap">
        <canvas ref={canvasRef} class="wb-stage-canvas" />
        <div class="wb-stage-hud">
          {[0.5, 1.0, 1.5, 2.1].map((z) => (
            <button key={z} class={`wb-btn ${Math.abs(zoom - z) < 0.08 ? 'active' : ''}`} onClick={() => setZoom(z)}>
              {z}×
            </button>
          ))}
          <button class={`wb-btn ${showSockets ? 'active' : ''}`} onClick={() => setShowSockets((v) => !v)}>
            Sockets
          </button>
        </div>
      </main>

      <aside class="wb-inspector">
        <div class="wb-modes">
          <button class={`wb-btn ${inspectorTab === 'params' ? 'active' : ''}`} onClick={() => setInspectorTab('params')}>Params</button>
          <button class={`wb-btn ${inspectorTab === 'json' ? 'active' : ''}`} onClick={() => setInspectorTab('json')}>JSON</button>
          <button class={`wb-btn ${inspectorTab === 'qa' ? 'active' : ''}`} onClick={() => setInspectorTab('qa')}>
            QA {qa ? (qa.ok ? '✓' : '!') : ''}
          </button>
        </div>

        {inspectorTab === 'params' && selected && draftSpec && (
          <div>
            <div class="wb-section-title">{selected.target}</div>
            <div class="wb-field">
              <label><span>Custom .glb Override</span></label>
              <input
                type="text"
                placeholder={`art_src/meshes/${selected.faction}/${selected.id}.glb`}
                value={draftSpec.customMesh ?? ''}
                onInput={(e) => updateTop('customMesh', (e.target as HTMLInputElement).value || null)}
              />
            </div>

            {selected.category === 'buildings' && (
              <>
                {[
                  ['wallHeight', 0.35, 1.8, 0.04],
                  ['roofHeight', 0.15, 0.9, 0.03],
                  ['roofOverhang', 0.02, 0.25, 0.01],
                  ['scaleMul', 0.7, 1.35, 0.02],
                ].map(([k, lo, hi, st]) => (
                  <div class="wb-field" key={k as string}>
                    <label><span>{k}</span><span>{Number(draftSpec.params?.[k as string] ?? 1).toFixed(2)}</span></label>
                    <input
                      type="range"
                      min={lo}
                      max={hi}
                      step={st}
                      value={draftSpec.params?.[k as string] ?? 1}
                      onInput={(e) => updateParam('params', k as string, Number((e.target as HTMLInputElement).value))}
                    />
                  </div>
                ))}
              </>
            )}

            {selected.category === 'units' && (
              <>
                {[
                  ['heightScale', 0.8, 1.25, 0.02],
                  ['headScale', 0.85, 1.3, 0.02],
                  ['shoulderWidth', 0.85, 1.35, 0.02],
                  ['strideScale', 0.6, 1.4, 0.04],
                  ['bobScale', 0.4, 1.6, 0.05],
                  ['swingScale', 0.4, 1.6, 0.05],
                ].map(([k, lo, hi, st]) => (
                  <div class="wb-field" key={k as string}>
                    <label><span>{k}</span><span>{Number(draftSpec.proportions?.[k as string] ?? 1).toFixed(2)}</span></label>
                    <input
                      type="range"
                      min={lo}
                      max={hi}
                      step={st}
                      value={draftSpec.proportions?.[k as string] ?? 1}
                      onInput={(e) => updateParam('proportions', k as string, Number((e.target as HTMLInputElement).value))}
                    />
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {inspectorTab === 'json' && (
          <textarea
            class="wb-json-area"
            value={rawJson}
            onInput={(e) => setRawJson((e.target as HTMLTextAreaElement).value)}
          />
        )}

        {inspectorTab === 'qa' && (
          <div class="wb-qa-card">
            {qa ? (
              <>
                <div class={qa.ok ? 'wb-qa-ok' : 'wb-qa-err'}>
                  {qa.ok ? 'PASS — All strict QA gates green' : `FAIL — ${qa.errors.length} error(s)`}
                </div>
                <div>Warnings: <span class="wb-qa-warn">{qa.warnings.length}</span></div>
                {uMetric && (
                  <div style={{ marginTop: 6 }}>
                    <div>Foot error: {uMetric.footErrLogicalPx} px</div>
                    <div>Walk height CV: {uMetric.walkHeightCV}</div>
                    <div>Tunic coverage: {(uMetric.tunicCoverage * 100).toFixed(1)}%</div>
                    <div>Border clips: {uMetric.borderClips}</div>
                  </div>
                )}
                <div class="wb-section-title">Atlas Shards</div>
                {qa.shards.map((sh) => (
                  <div key={sh.name}>
                    {sh.name}: {(sh.bytes / 1024).toFixed(1)} KB ({sh.w}×{sh.h}, {sh.frames}f)
                  </div>
                ))}
              </>
            ) : (
              <div>No QA report generated yet.</div>
            )}
            <button
              class="wb-btn"
              style={{ marginTop: 8, width: '100%' }}
              disabled={rebuilding}
              onClick={() => void runQaNow()}
            >
              {rebuilding ? 'Running...' : qa ? 'Re-run QA' : 'Run QA'}
            </button>
          </div>
        )}

        <button class="wb-btn primary" disabled={rebuilding || !selected} onClick={() => void saveAndRebuild()}>
          {rebuilding ? 'Rendering...' : 'Speichern & Neu rendern'}
        </button>
        <button class="wb-btn" disabled={!selected} onClick={exportJson}>
          Export JSON
        </button>

        {statusMsg && <div class="wb-qa-card">{statusMsg}</div>}
        {logs && <pre class="wb-status-log">{logs}</pre>}
      </aside>

      <footer class="wb-timeline">
        <button class="wb-btn" onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</button>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>Frame {frame}/{maxFrames - 1}</span>
          <input
            type="range"
            min={0}
            max={maxFrames - 1}
            value={frame}
            onInput={(e) => { setPlaying(false); setFrame(Number((e.target as HTMLInputElement).value)); }}
          />
        </label>
        <select class="wb-btn" value={speed} onChange={(e) => setSpeed(Number((e.target as HTMLSelectElement).value))}>
          <option value={0.25}>0.25×</option>
          <option value={0.5}>0.5×</option>
          <option value={1}>1×</option>
          <option value={2}>2×</option>
        </select>

        {activeCategory === 'buildings' ? (
          <>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Build {constructionPct}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={constructionPct}
                onInput={(e) => setConstructionPct(Number((e.target as HTMLInputElement).value))}
              />
            </label>
            <button class={`wb-btn ${producing ? 'active' : ''}`} onClick={() => setProducing((v) => !v)}>
              {producing ? 'Producing' : 'Idle'}
            </button>
          </>
        ) : (
          <>
            <select class="wb-btn" value={action} onChange={(e) => { setAction((e.target as HTMLSelectElement).value as UnitActionName); setFrame(0); }}>
              {(['walk', 'idle', 'crouch', 'work', 'death'] as UnitActionName[]).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <select class="wb-btn" value={dir} onChange={(e) => setDir((e.target as HTMLSelectElement).value as WorkbenchStageState['dir'])}>
              {(['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw'] as WorkbenchStageState['dir'][]).map((d) => (
                <option key={d} value={d}>{d.toUpperCase()}</option>
              ))}
            </select>
            <div class="wb-swatches">
              {PLAYER_COLOR_IDS.map((cid) => (
                <button
                  key={cid}
                  class={`wb-swatch ${colorId === cid ? 'active' : ''}`}
                  title={PLAYER_COLORS[cid].name}
                  style={{ background: PLAYER_COLORS[cid].hex }}
                  onClick={() => setColorId(cid)}
                />
              ))}
            </div>
          </>
        )}
      </footer>
    </div>
  );
}
