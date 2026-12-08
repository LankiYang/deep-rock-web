// 零外部依赖 RFC 6455 WebSocket 四人联机大厅与实时同步中枢（基于 Node 22 原生 http upgrade）
import crypto from 'node:crypto';
import { sendJson } from '../http/respond.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALL_CLASSES = ['driller', 'engineer', 'gunner', 'scout'];
const BOT_NAMES = {
  driller: '铁锤 · 钻机手(AI)',
  engineer: '齿轮 · 工程师(AI)',
  gunner: '雷霆 · 枪手(AI)',
  scout: '飞鹰 · 侦察兵(AI)',
};
const MAX_FRAME_BYTES = 256 * 1024;
const MAX_PLAYERS = 4;

// ---------- RFC 6455 帧编解码 ----------
export function encodeWsFrame(payload, opcode = 0x1) {
  const buf = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : Buffer.from(payload);
  const len = buf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, buf]);
}

function tryDecodeFrame(buf) {
  if (buf.length < 2) return null;
  const b0 = buf[0];
  const b1 = buf[1];
  const opcode = b0 & 0x0f;
  const masked = (b1 & 0x80) !== 0;
  let payloadLen = b1 & 0x7f;
  let offset = 2;
  if (payloadLen === 126) {
    if (buf.length < 4) return null;
    payloadLen = buf.readUInt16BE(2);
    offset = 4;
  } else if (payloadLen === 127) {
    if (buf.length < 10) return null;
    const big = buf.readBigUInt64BE(2);
    if (big > BigInt(MAX_FRAME_BYTES)) return { error: 'frame_too_large' };
    payloadLen = Number(big);
    offset = 10;
  }
  if (payloadLen > MAX_FRAME_BYTES) return { error: 'frame_too_large' };
  const maskLen = masked ? 4 : 0;
  const total = offset + maskLen + payloadLen;
  if (buf.length < total) return null;

  const data = Buffer.allocUnsafe(payloadLen);
  if (masked) {
    const m0 = buf[offset], m1 = buf[offset + 1], m2 = buf[offset + 2], m3 = buf[offset + 3];
    const start = offset + 4;
    for (let i = 0; i < payloadLen; i++) {
      const mk = i % 4 === 0 ? m0 : i % 4 === 1 ? m1 : i % 4 === 2 ? m2 : m3;
      data[i] = buf[start + i] ^ mk;
    }
  } else {
    buf.copy(data, 0, offset, offset + payloadLen);
  }
  return { opcode, data, consumed: total };
}

function cleanStr(v, maxLen, fallback) {
  if (typeof v !== 'string') return fallback;
  const s = v.trim().slice(0, maxLen);
  return s || fallback;
}

function validClass(cls) {
  return ALL_CLASSES.includes(cls) ? cls : 'driller';
}

export function createCoopHub({ logger = null, metrics = null } = {}) {
  const clients = new Map(); // id -> client
  const rooms = new Map();   // code -> room
  let attachedServer = null;

  function genRoomCode() {
    for (let i = 0; i < 64; i++) {
      let c = '';
      for (let k = 0; k < 4; k++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
    return 'DRG' + crypto.randomInt(10, 99);
  }

  function send(client, obj) {
    if (!client || client.closed || client.socket.destroyed) return;
    try {
      client.socket.write(encodeWsFrame(JSON.stringify(obj), 0x1));
    } catch {
      // ignore broken pipe; close handler cleans up
    }
  }

  function roomSnapshot(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      status: room.status,
      seed: room.seed,
      config: { ...room.config },
      members: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        clsId: m.clsId,
        ready: m.ready,
        isHost: m.id === room.hostId,
        isBot: false,
      })),
    };
  }

  function broadcastRoom(room, obj, exceptId = null) {
    const frame = encodeWsFrame(JSON.stringify(obj), 0x1);
    for (const m of room.members) {
      if (m.id === exceptId) continue;
      const cl = clients.get(m.id);
      if (cl && !cl.closed && !cl.socket.destroyed) {
        try {
          cl.socket.write(frame);
        } catch {}
      }
    }
  }

  function listOpenRooms() {
    const out = [];
    for (const r of rooms.values()) {
      out.push({
        code: r.code,
        hostName: r.members.find((m) => m.id === r.hostId)?.name || '矮人队长',
        players: r.members.length,
        maxPlayers: MAX_PLAYERS,
        status: r.status,
        mission: r.config.mission,
        biome: r.config.biome,
        hazard: r.config.hazard,
        fillBots: r.config.fillBots,
      });
    }
    return out;
  }

  function leaveCurrentRoom(client) {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;
    room.members = room.members.filter((m) => m.id !== client.id);
    if (room.members.length === 0) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === client.id) {
      room.hostId = room.members[0].id;
    }
    broadcastRoom(room, { type: 'member_left', id: client.id, hostId: room.hostId });
    broadcastRoom(room, { type: 'room_state', room: roomSnapshot(room) });
  }

  function handleMessage(client, msg) {
    if (!msg || typeof msg !== 'object') return;
    const type = msg.type;

    if (type === 'list_rooms') {
      send(client, { type: 'rooms', rooms: listOpenRooms() });
      return;
    }

    if (type === 'create_room') {
      leaveCurrentRoom(client);
      const code = genRoomCode();
      const clsId = validClass(msg.clsId);
      const name = cleanStr(msg.name, 20, '矮人队长');
      const cfg = msg.config || {};
      const room = {
        code,
        hostId: client.id,
        status: 'lobby',
        seed: 0,
        config: {
          mission: cleanStr(cfg.mission, 16, 'mining'),
          biome: cleanStr(cfg.biome, 16, 'crystal'),
          length: Math.max(1, Math.min(3, Number(cfg.length) || 2)),
          hazard: Math.max(1, Math.min(5, Number(cfg.hazard) || 2)),
          mutator: cleanStr(cfg.mutator, 16, 'none'),
          seed: cleanStr(cfg.seed, 24, ''),
          fillBots: cfg.fillBots !== false,
        },
        members: [{ id: client.id, name, clsId, ready: true }],
      };
      rooms.set(code, room);
      client.roomCode = code;
      send(client, { type: 'room_joined', selfId: client.id, room: roomSnapshot(room) });
      return;
    }

    if (type === 'join_room') {
      const code = cleanStr(msg.code, 10, '').toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        send(client, { type: 'error', code: 'room_not_found', message: `未找到房间 ${code}` });
        return;
      }
      if (room.members.length >= MAX_PLAYERS) {
        send(client, { type: 'error', code: 'room_full', message: '房间已满（最多 4 名矮人）' });
        return;
      }
      leaveCurrentRoom(client);
      const used = new Set(room.members.map((m) => m.clsId));
      const requested = validClass(msg.clsId);
      const clsId = used.has(requested) ? (ALL_CLASSES.find((c) => !used.has(c)) || requested) : requested;
      const name = cleanStr(msg.name, 20, `矿工#${room.members.length + 1}`);
      room.members.push({ id: client.id, name, clsId, ready: false });
      client.roomCode = code;
      send(client, { type: 'room_joined', selfId: client.id, room: roomSnapshot(room) });
      broadcastRoom(room, { type: 'room_state', room: roomSnapshot(room) }, client.id);
      // 若任务已经开始，支持中途加入（下发当前任务种子和名单）
      if (room.status === 'playing') {
        send(client, {
          type: 'mission_start',
          seed: room.seed,
          hostId: room.hostId,
          config: { ...room.config },
          roster: buildRoster(room),
        });
      }
      return;
    }

    if (type === 'leave_room') {
      leaveCurrentRoom(client);
      send(client, { type: 'left_room' });
      return;
    }

    const room = client.roomCode ? rooms.get(client.roomCode) : null;
    if (!room) {
      send(client, { type: 'error', code: 'not_in_room', message: '尚未加入房间' });
      return;
    }

    if (type === 'update_member') {
      const m = room.members.find((x) => x.id === client.id);
      if (!m) return;
      if (msg.clsId) m.clsId = validClass(msg.clsId);
      if (typeof msg.ready === 'boolean') m.ready = msg.ready;
      if (msg.name) m.name = cleanStr(msg.name, 20, m.name);
      broadcastRoom(room, { type: 'room_state', room: roomSnapshot(room) });
      return;
    }

    if (type === 'update_config') {
      if (room.hostId !== client.id) return;
      const c = msg.config || {};
      if (c.mission) room.config.mission = cleanStr(c.mission, 16, room.config.mission);
      if (c.biome) room.config.biome = cleanStr(c.biome, 16, room.config.biome);
      if (c.length) room.config.length = Math.max(1, Math.min(3, Number(c.length) || 2));
      if (c.hazard) room.config.hazard = Math.max(1, Math.min(5, Number(c.hazard) || 2));
      if (typeof c.mutator === 'string') room.config.mutator = cleanStr(c.mutator, 16, 'none');
      if (typeof c.seed === 'string') room.config.seed = cleanStr(c.seed, 24, '');
      if (typeof c.fillBots === 'boolean') room.config.fillBots = c.fillBots;
      broadcastRoom(room, { type: 'room_state', room: roomSnapshot(room) });
      return;
    }

    if (type === 'start_mission') {
      if (room.hostId !== client.id) {
        send(client, { type: 'error', code: 'host_only', message: '仅房主可以发射空降舱' });
        return;
      }
      let seed = Number(room.config.seed);
      if (!Number.isFinite(seed) || seed === 0) seed = crypto.randomInt(100000, 999999);
      room.seed = seed;
      room.status = 'playing';
      const roster = buildRoster(room);
      broadcastRoom(room, {
        type: 'mission_start',
        seed,
        hostId: room.hostId,
        config: { ...room.config },
        roster,
      });
      broadcastRoom(room, { type: 'room_state', room: roomSnapshot(room) });
      return;
    }

    if (type === 'return_lobby') {
      if (room.hostId !== client.id) return;
      room.status = 'lobby';
      broadcastRoom(room, { type: 'room_state', room: roomSnapshot(room) });
      return;
    }

    if (type === 'player_state') {
      const m = room.members.find((x) => x.id === client.id);
      if (!m) return;
      broadcastRoom(room, {
        type: 'peer_state',
        id: client.id,
        name: m.name,
        clsId: m.clsId,
        state: msg.state || {},
      }, client.id);
      return;
    }

    if (type === 'event') {
      broadcastRoom(room, {
        type: 'peer_event',
        from: client.id,
        kind: cleanStr(msg.kind, 24, ''),
        payload: msg.payload || {},
      }, client.id);
      return;
    }

    if (type === 'chat') {
      const m = room.members.find((x) => x.id === client.id);
      const text = cleanStr(msg.text, 160, '');
      if (!text) return;
      broadcastRoom(room, {
        type: 'chat',
        from: client.id,
        name: m?.name || '矿工',
        clsId: m?.clsId || 'driller',
        text,
      });
    }
  }

  function buildRoster(room) {
    const roster = room.members.map((m) => ({
      id: m.id,
      name: m.name,
      clsId: m.clsId,
      isBot: false,
      isHost: m.id === room.hostId,
    }));
    if (room.config.fillBots && roster.length < MAX_PLAYERS) {
      const used = new Set(roster.map((r) => r.clsId));
      const pool = ALL_CLASSES.filter((c) => !used.has(c)).concat(ALL_CLASSES);
      let idx = 0;
      while (roster.length < MAX_PLAYERS) {
        const clsId = pool[idx++];
        roster.push({
          id: `bot-${clsId}-${roster.length}`,
          name: BOT_NAMES[clsId],
          clsId,
          isBot: true,
          isHost: false,
        });
      }
    }
    return roster;
  }

  function handleUpgrade(req, socket, head) {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/coop') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const id = 'p-' + crypto.randomBytes(4).toString('hex');
    const client = { id, socket, roomCode: null, closed: false, buf: Buffer.alloc(0) };
    clients.set(id, client);
    if (metrics) metrics.gauge('drg_coop_clients', clients.size);
    send(client, { type: 'welcome', id, rooms: listOpenRooms() });

    const onChunk = (chunk) => {
      if (client.closed) return;
      client.buf = client.buf.length ? Buffer.concat([client.buf, chunk]) : chunk;
      while (client.buf.length >= 2) {
        const res = tryDecodeFrame(client.buf);
        if (!res) break;
        if (res.error) {
          socket.destroy();
          return;
        }
        client.buf = client.buf.subarray(res.consumed);
        if (res.opcode === 0x8) {
          try { socket.write(encodeWsFrame('', 0x8)); } catch {}
          socket.end();
          return;
        }
        if (res.opcode === 0x9) {
          try { socket.write(encodeWsFrame(res.data, 0xa)); } catch {}
          continue;
        }
        if (res.opcode === 0x1) {
          try {
            const parsed = JSON.parse(res.data.toString('utf8'));
            handleMessage(client, parsed);
          } catch {
            send(client, { type: 'error', code: 'bad_json', message: '无效 JSON 消息' });
          }
        }
      }
    };

    const cleanup = () => {
      if (client.closed) return;
      client.closed = true;
      leaveCurrentRoom(client);
      clients.delete(id);
      if (metrics) metrics.gauge('drg_coop_clients', clients.size);
    };

    socket.on('data', onChunk);
    socket.on('close', cleanup);
    socket.on('error', cleanup);
    if (head && head.length) onChunk(head);
    if (logger) logger.log('info', 'coop client connected', { id });
  }

  return {
    attach(httpServer) {
      attachedServer = httpServer;
      httpServer.on('upgrade', handleUpgrade);
    },
    registerRoutes(router) {
      router.get('/api/v1/rooms', async (ctx) => {
        sendJson(ctx.res, 200, { rooms: listOpenRooms() });
      });
    },
    stats() {
      return { clients: clients.size, rooms: rooms.size };
    },
    close() {
      if (attachedServer) {
        attachedServer.removeListener('upgrade', handleUpgrade);
        attachedServer = null;
      }
      for (const cl of clients.values()) {
        cl.closed = true;
        try { cl.socket.write(encodeWsFrame('', 0x8)); } catch {}
        cl.socket.destroy();
      }
      clients.clear();
      rooms.clear();
    },
  };
}
