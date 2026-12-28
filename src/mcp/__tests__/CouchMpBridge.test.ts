import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { GameSessionManager } from '../GameSessionManager';

function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to pick ephemeral port'));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
    srv.once('error', reject);
  });
}

async function waitForRelay(port: number, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (res.ok) return;
    } catch {
      // retry until listening
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`mp-relay.mjs did not become ready on port ${port}`);
}

describe('GameSessionManager Couch Multiplayer Bridge', () => {
  let relayProc: ChildProcess | undefined;
  let relayUrl: string;
  let hostMgr: GameSessionManager;
  let guestMgr: GameSessionManager;

  beforeAll(async () => {
    const port = await pickFreePort();
    relayUrl = `ws://127.0.0.1:${port}`;
    const scriptPath = path.resolve(__dirname, '../../../scripts/mp-relay.mjs');
    relayProc = spawn(process.execPath, [scriptPath], {
      env: { ...process.env, PORT: String(port) },
      stdio: 'ignore',
    });
    await waitForRelay(port);
  });

  afterAll(async () => {
    hostMgr?.disposeAll();
    guestMgr?.disposeAll();
    if (relayProc && relayProc.exitCode === null) {
      await new Promise<void>((resolve) => {
        relayProc!.once('exit', () => resolve());
        relayProc!.kill('SIGTERM');
      });
    }
  });

  test('creates a couch room, joins as guest, starts match, queues lockstep command, and chats', async () => {
    hostMgr = new GameSessionManager({ relayUrl });
    guestMgr = new GameSessionManager({ relayUrl });

    const created = (await hostMgr.createCouchRoom({
      nation: 'romans',
      mode: 'coop',
      mapSize: 56,
    })) as { gameId: string; roomCode: string; playerId: number };
    expect(created.roomCode).toMatch(/^[A-Z0-9]{4}$/);
    expect(created.playerId).toBe(1);

    const joined = (await guestMgr.joinCouchRoom({
      roomCode: created.roomCode,
      nation: 'vikings',
    })) as { gameId: string; roomCode: string; playerId: number };
    expect(joined.roomCode).toBe(created.roomCode);
    expect(joined.playerId).toBe(2);

    const started = (await hostMgr.startCouchMatch(created.gameId)) as {
      started: boolean;
      summary: { mode: string; roomCode: string };
    };
    expect(started.started).toBe(true);
    expect(started.summary.mode).toBe('couch_mp');

    // Wait briefly for guest to receive start_match broadcast
    await new Promise((r) => setTimeout(r, 120));
    const guestSession = guestMgr.getSession(joined.gameId);
    expect(guestSession.mpStarted).toBe(true);
    expect(guestSession.loop).not.toBeNull();

    // Queue a command via lockstep on host
    const queued = hostMgr.dispatchAction(created.gameId, {
      type: 'recall_specialist',
      payload: { kind: 'scout' },
    });
    expect(queued.ok).toBe(true);
    expect(queued.resultCode).toBe('queued_lockstep');

    const chatRes = hostMgr.sendChat(created.gameId, 'GLHF!');
    expect(chatRes.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(guestSession.recentChat.some((c) => c.text === 'GLHF!')).toBe(true);

    hostMgr.endMatch(created.gameId);
    guestMgr.endMatch(joined.gameId);
  });
});
