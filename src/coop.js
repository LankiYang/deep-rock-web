// 前端四人联机客户端：原生浏览器 WebSocket 房间大厅 + 15Hz 玩家状态同步 + 地形挖掘/工具/救援事件同步
import { CLASSES } from './data.js';

export class CoopClient {
  constructor(G) {
    this.G = G;
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.serverUrl = this._defaultUrl();
    this.selfId = null;
    this.room = null;
    this.openRooms = [];
    this.chatLog = [];
    this.error = '';
    this.nick = (G.save && G.save.nick) || '矮人矿工';
    this._syncAcc = 0;
    this._pendingSalute = false;
    this._onChange = null;
  }

  _defaultUrl() {
    if (typeof location !== 'undefined' && /^https?:/.test(location.protocol)) {
      return location.origin.replace(/^http/, 'ws') + '/ws/coop';
    }
    return 'ws://127.0.0.1:8787/ws/coop';
  }

  setOnChange(fn) {
    this._onChange = fn;
  }

  _notify() {
    if (this._onChange) this._onChange();
  }

  isHost() {
    return !!(this.room && this.selfId && this.room.hostId === this.selfId);
  }

  connect(url = this.serverUrl) {
    this.serverUrl = (url || this._defaultUrl()).trim();
    this.disconnect(true);
    this.connecting = true;
    this.error = '';
    this._notify();
    try {
      const ws = new WebSocket(this.serverUrl);
      this.ws = ws;
      ws.addEventListener('open', () => {
        this.connected = true;
        this.connecting = false;
        this.error = '';
        this._notify();
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          this._handleMessage(msg);
        } catch {}
      });
      ws.addEventListener('close', () => {
        this.connected = false;
        this.connecting = false;
        this.room = null;
        this.ws = null;
        this._notify();
      });
      ws.addEventListener('error', () => {
        this.connecting = false;
        this.error = '无法连接联机服务器（请先运行 npm --prefix server start 或检查地址）';
        this._notify();
      });
    } catch (e) {
      this.connecting = false;
      this.error = 'WebSocket 地址格式无效';
      this._notify();
    }
  }

  disconnect(silent = false) {
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
    this.room = null;
    if (!silent) this._notify();
  }

  _send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  refreshRooms() {
    return this._send({ type: 'list_rooms' });
  }

  createRoom(cfg, clsId, name = this.nick) {
    this.nick = name || this.nick;
    return this._send({ type: 'create_room', name: this.nick, clsId, config: cfg });
  }

  joinRoom(code, clsId, name = this.nick) {
    this.nick = name || this.nick;
    return this._send({ type: 'join_room', code: String(code || '').trim().toUpperCase(), clsId, name: this.nick });
  }

  leaveRoom() {
    this._send({ type: 'leave_room' });
    this.room = null;
    this._notify();
  }

  updateMember(patch) {
    return this._send({ type: 'update_member', ...patch });
  }

  updateConfig(cfg) {
    return this._send({ type: 'update_config', config: cfg });
  }

  startMission() {
    return this._send({ type: 'start_mission' });
  }

  sendChat(text) {
    return this._send({ type: 'chat', text });
  }

  sendEvent(kind, payload = {}) {
    if (!this.connected || !this.room) return;
    this._send({ type: 'event', kind, payload });
  }

  markSalute() {
    this._pendingSalute = true;
    this.sendEvent('salute', {});
  }

  tick(dt) {
    if (!this.connected || !this.room || this.G.state !== 'playing' || !this.G.player) return;
    this._syncAcc += dt;
    if (this._syncAcc < 1 / 15) return;
    this._syncAcc = 0;
    const p = this.G.player;
    this._send({
      type: 'player_state',
      state: {
        x: +p.pos.x.toFixed(2),
        y: +p.pos.y.toFixed(2),
        z: +p.pos.z.toFixed(2),
        yaw: +p.yaw.toFixed(3),
        pitch: +p.pitch.toFixed(3),
        hp: Math.round(p.hp),
        maxHp: Math.round(p.maxHp),
        shield: Math.round(p.shield),
        maxShield: Math.round(p.maxShield),
        downed: !!p.downed,
        inPod: !!(this.G.mission && this.G.mission.inPod),
        salute: this._pendingSalute,
      },
    });
    this._pendingSalute = false;
  }

  _handleMessage(msg) {
    const G = this.G;
    if (msg.type === 'welcome') {
      this.selfId = msg.id;
      this.openRooms = msg.rooms || [];
      this._notify();
      return;
    }
    if (msg.type === 'rooms') {
      this.openRooms = msg.rooms || [];
      this._notify();
      return;
    }
    if (msg.type === 'room_joined') {
      this.selfId = msg.selfId || this.selfId;
      this.room = msg.room;
      this.error = '';
      this._notify();
      return;
    }
    if (msg.type === 'room_state') {
      this.room = msg.room;
      this._notify();
      return;
    }
    if (msg.type === 'left_room') {
      this.room = null;
      this._notify();
      return;
    }
    if (msg.type === 'member_left') {
      if (G.squad) G.squad.removeMember(msg.id);
      if (G.hud && G.state === 'playing') G.hud.toast('一名联机队友已离开任务');
      return;
    }
    if (msg.type === 'error') {
      this.error = msg.message || msg.code || '联机错误';
      if (G.hud && G.state === 'playing') G.hud.toast(this.error);
      this._notify();
      return;
    }
    if (msg.type === 'chat') {
      this.chatLog.push({ name: msg.name, clsId: msg.clsId, text: msg.text });
      if (this.chatLog.length > 30) this.chatLog.shift();
      if (G.hud && G.state === 'playing') G.hud.toast(`${msg.name}：${msg.text}`);
      this._notify();
      return;
    }
    if (msg.type === 'mission_start') {
      const me = (msg.roster || []).find((r) => r.id === this.selfId);
      const roster = (msg.roster || []).map((r) => ({ ...r, isLocal: r.id === this.selfId }));
      const cfg = {
        ...msg.config,
        seed: String(msg.seed),
        cls: me ? me.clsId : (G.ui?.cfg?.cls || 'driller'),
        squadMode: 'coop',
        roster,
      };
      G.startMission(cfg);
      return;
    }
    if (msg.type === 'peer_state') {
      if (G.squad && G.state === 'playing') {
        G.squad.applyRemoteState(msg.id, { ...msg.state, name: msg.name, clsId: msg.clsId });
      }
      return;
    }
    if (msg.type === 'peer_event') {
      this._applyPeerEvent(msg.from, msg.kind, msg.payload || {});
    }
  }

  _applyPeerEvent(fromId, kind, d) {
    const G = this.G;
    if (G.state !== 'playing' || !G.world) return;
    if (kind === 'dig') {
      G.world.digSphere(d.x, d.y, d.z, d.r || 1.2, d.power || 1);
    } else if (kind === 'platform') {
      G.world.addPlatform(d.x, d.y, d.z, d.r || 2.5, 0.52);
      G.audio.play('platform', { pos: d, vol: 0.7 });
    } else if (kind === 'flare') {
      G.weapons.addFlare(d.x, d.y, d.z, d.bright || 1, d.life || 24, d.radius || 22, !!d.warm);
    } else if (kind === 'shield') {
      G.weapons.addZone('shield', d.x, d.y, d.z, d.r || 3.8, d.life || 9, {});
      G.audio.play('shieldUp', { pos: d, vol: 0.8 });
    } else if (kind === 'sentry') {
      G.weapons.deploySentryAt(d.x, d.y, d.z, d.yaw || 0, 240, 4);
    } else if (kind === 'zipline') {
      const a = G.weapons.addAnchor(d.ax, d.ay, d.az);
      const b = G.weapons.addAnchor(d.bx, d.by, d.bz);
      G.weapons.makeZipline(a, b);
    } else if (kind === 'ping') {
      G.mission.addPing(d.x, d.y, d.z, d.label || '标记', d.color || '#58e6ff', 10);
      G.audio.play('ping', { pos: d, vol: 0.65 });
    } else if (kind === 'salute') {
      const m = G.squad && G.squad.members.find((x) => x.id === fromId);
      if (m) m.saluteT = 1.45;
      G.audio.play('rockStone', { vol: 0.65 });
      G.hud.toast(`${m ? m.name : '队友'}：「岩神启动！」`);
    } else if (kind === 'revive') {
      if (d.targetId === this.selfId && G.player && G.player.downed) {
        G.player.finishRevive();
        G.hud.toast('联机队友扶起了你！岩神启动！');
      } else if (G.squad) {
        const tm = G.squad.members.find((x) => x.id === d.targetId);
        if (tm && tm.downed) G.squad.reviveMember(tm, true);
      }
    } else if (kind === 'deposit') {
      if (d.nitra) G.mission.nitra += d.nitra;
      if (d.banked) {
        for (const k in d.banked) {
          if (G.mission.banked[k] !== undefined) G.mission.banked[k] += d.banked[k];
        }
      }
      if (d.eggs) G.mission.eggsDeposited += d.eggs;
      if (d.aquarqs) G.mission.aquarqsDeposited += d.aquarqs;
      G.mission.checkPrimary();
      G.mission.updateObjectives();
    } else if (kind === 'extract') {
      if (G.mission.state !== 'extract') G.mission.callExtraction();
    }
  }
}

export function classNameCN(clsId) {
  return (CLASSES[clsId] && CLASSES[clsId].name) || clsId;
}
