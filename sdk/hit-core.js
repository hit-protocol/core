/**
 * HIT-1.0 Core Protocol Engine
 * Hierarchical Intent Tree - Framework-Agnostic Core
 * @version 1.0.0
 */
(function (global) {
  'use strict';

  // -- HIT.EventBus -------------------------------------------------------------
  const EventBus = (() => {
    const listeners = {};
    return {
      on(event, callback) {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(callback);
        return () => this.off(event, callback);
      },
      off(event, callback) {
        if (!listeners[event]) return;
        listeners[event] = listeners[event].filter(cb => cb !== callback);
      },
      emit(event, data) {
        (listeners[event] || []).forEach(cb => { try { cb(data); } catch(e) { console.error('[HIT:EventBus]', e); } });
        (listeners['*'] || []).forEach(cb => { try { cb({ event, data }); } catch(e) {} });
      },
      clear(event) { if (event) delete listeners[event]; else Object.keys(listeners).forEach(k => delete listeners[k]); }
    };
  })();

  // -- HIT.NodeSchema ------------------------------------------------------------
  const NodeSchema = {
    create(config = {}) {
      return {
        hit_version: '1.0',
        uid: config.uid || `node_${Date.now()}`,
        role: config.role || 'action',
        intent: Object.assign({ domain: 'general', action: 'interact', object: 'element', context: null }, config.intent),
        hierarchy: Object.assign({ parent_id: null, children: [] }, config.hierarchy),
        state: Object.assign({ status: 'idle', enabled: true, visible: true, value: null, errors: [] }, config.state),
        actions: config.actions || [],
        requires: config.requires || [],
        metadata: Object.assign({ label: config.uid || 'Unnamed Node', description: '', bounds: null }, config.metadata)
      };
    },
    validate(config) {
      const errors = [];
      if (!config || typeof config !== 'object') errors.push('Node must be an object');
      if (!config.uid || typeof config.uid !== 'string') errors.push('uid must be a non-empty string');
      if (config.uid && !/^[a-zA-Z0-9_.\-]+$/.test(config.uid)) errors.push('uid: invalid characters');
      const validRoles = ['action','input','navigation','container','view'];
      if (config.role && !validRoles.includes(config.role)) errors.push(`role must be one of: ${validRoles.join(', ')}`);
      return { valid: errors.length === 0, errors };
    }
  };

  // -- HIT.Guardrail -------------------------------------------------------------
  const Guardrail = (() => {
    let _pending = null;
    return {
      requiresConfirmation(node, action) { return action.risk === 'high'; },
      requestConfirmation(node, action, params) {
        return new Promise(resolve => {
          _pending = { node, action, params, resolve };
          const grPayload = {
            uid: node.uid,
            label: node.metadata ? node.metadata.label : node.uid,
            action: action.name,
            params,
            risk: action.risk,
            confirm: () => { _pending = null; EventBus.emit('guardrail:confirmed', { uid: node.uid }); resolve(true); },
            reject:  () => { _pending = null; EventBus.emit('guardrail:rejected',  { uid: node.uid }); resolve(false); }
          };
          EventBus.emit('guardrail:pending', grPayload);
          // Broadcast over WebSocket so the Python agent is notified
          if (IntentSocket.status === 'connected') {
            IntentSocket.send({ type: 'GUARDRAIL_PENDING', payload: { uid: node.uid, action: action.name, label: grPayload.label } });
          }
        });
      },
      getPending() { return _pending; },
      confirm() { if (_pending) { _pending.resolve(true);  _pending = null; } },
      reject()  { if (_pending) { _pending.resolve(false); _pending = null; } }
    };
  })();

  // -- HIT.KillSwitch ------------------------------------------------------------
  const KillSwitch = (() => {
    let _active = false, _reason = null;
    return {
      get isActive() { return _active; },
      get reason()   { return _reason; },
      engage(reason = 'Manual disconnect') {
        if (_active) return;
        _active = true; _reason = reason;
        EventBus.emit('killswitch:engaged', { reason, timestamp: new Date().toISOString() });
      },
      release() {
        if (!_active) return;
        _active = false; _reason = null;
        EventBus.emit('killswitch:released', { timestamp: new Date().toISOString() });
      },
      assertNotActive() {
        if (_active) throw new Error(`[HIT] Frozen. Kill switch: ${_reason}`);
      }
    };
  })();

  // -- HIT.GhostHighlight --------------------------------------------------------
  const GhostHighlight = (() => {
    let _el = null, _frame = null, _uid = null;
    function _ensure() {
      if (_el) return;
      _el = document.createElement('div');
      _el.id = 'hit-ghost-highlight';
      Object.assign(_el.style, {
        position: 'fixed', pointerEvents: 'none', zIndex: '999999', display: 'none',
        border: '2px solid rgba(124,58,237,0.9)', borderRadius: '6px',
        boxShadow: '0 0 0 4px rgba(124,58,237,0.25), 0 0 24px rgba(124,58,237,0.5)',
        transition: 'all 0.15s ease'
      });
      const tag = document.createElement('div');
      tag.id = 'hit-ghost-tag';
      Object.assign(tag.style, {
        position: 'absolute', top: '-26px', left: '-2px',
        background: 'linear-gradient(135deg,#7C3AED,#06B6D4)',
        color: '#fff', fontSize: '11px', fontFamily: 'JetBrains Mono,monospace',
        padding: '2px 8px', borderRadius: '4px 4px 0 0', whiteSpace: 'nowrap'
      });
      _el.appendChild(tag);
      document.body.appendChild(_el);
    }
    function _track(target) {
      if (_frame) cancelAnimationFrame(_frame);
      function upd() {
        if (!_el || !target) return;
        const r = target.getBoundingClientRect();
        Object.assign(_el.style, { left: (r.left-4)+'px', top: (r.top-4)+'px', width: (r.width+8)+'px', height: (r.height+8)+'px' });
        _frame = requestAnimationFrame(upd);
      }
      upd();
    }
    return {
      attach(target, uid) {
        _ensure();
        _uid = uid;
        const tag = document.getElementById('hit-ghost-tag');
        if (tag) tag.textContent = '?? ' + uid;
        _el.style.display = 'block';
        _track(target);
      },
      detach() { if (_el) _el.style.display = 'none'; if (_frame) cancelAnimationFrame(_frame); _uid = null; },
      get currentUid() { return _uid; }
    };
  })();

  // -- HIT.IntentSocket ----------------------------------------------------------
  const IntentSocket = (() => {
    let _ws = null, _status = 'disconnected', _rtimer = null;
    return {
      get status() { return _status; },
      connect(url) {
        if (_ws) _ws.close();
        _status = 'connecting';
        try {
          _ws = new WebSocket(url);
          _ws.onopen = () => { _status = 'connected'; EventBus.emit('socket:connected', { url }); this.send({ type: 'HIT_HELLO', payload: { hit_version: '1.0' } }); };
          _ws.onmessage = e => { try { const m = JSON.parse(e.data); EventBus.emit('socket:'+m.type, m.payload); EventBus.emit('socket:message', m); } catch(ex) {} };
          _ws.onerror = () => { _status = 'error'; };
          _ws.onclose = () => { _status = 'disconnected'; _rtimer = setTimeout(() => this.connect(url), 3000); };
        } catch(e) { _status = 'error'; }
      },
      disconnect() { if (_rtimer) clearTimeout(_rtimer); if (_ws) { _ws.onclose = null; _ws.close(); _ws = null; } _status = 'disconnected'; },
      send(msg) { if (_ws && _ws.readyState === 1) _ws.send(JSON.stringify(msg)); }
    };
  })();

  // -- HIT.Manager ---------------------------------------------------------------
  const Manager = (() => {
    const _nodes = new Map();
    function _tree(pid = null) {
      const r = [];
      _nodes.forEach(n => { if (n.hierarchy.parent_id === pid) r.push({ ...n, hierarchy: { ...n.hierarchy, children: _tree(n.uid) } }); });
      return r;
    }
    function _link(uid, pid) { if (pid && _nodes.has(pid)) { const p = _nodes.get(pid); if (!p.hierarchy.children.includes(uid)) p.hierarchy.children.push(uid); } }
    function _unlink(uid, pid) { if (pid && _nodes.has(pid)) { const p = _nodes.get(pid); p.hierarchy.children = p.hierarchy.children.filter(c => c !== uid); } }
    return {
      register(config) {
        const v = NodeSchema.validate(config);
        if (!v.valid) throw new Error('[HIT] Invalid node: ' + v.errors.join(', '));
        const node = NodeSchema.create(config);
        _nodes.set(node.uid, node);
        _link(node.uid, node.hierarchy.parent_id);
        EventBus.emit('manager:registered', { uid: node.uid, node });
        return node;
      },
      deregister(uid) {
        const node = _nodes.get(uid);
        if (!node) return;
        _unlink(uid, node.hierarchy.parent_id);
        _nodes.delete(uid);
        EventBus.emit('manager:deregistered', { uid });
      },
      getTree() { return _tree(null); },
      getAll() { return new Map(_nodes); },
      getNode(uid) { if (!_nodes.has(uid)) throw new Error('[HIT] Node not found: ' + uid); return { ..._nodes.get(uid) }; },
      patchState(uid, update) {
        if (!_nodes.has(uid)) throw new Error('[HIT] Node not found: ' + uid);
        const node = _nodes.get(uid);
        const prev = { ...node.state };
        Object.assign(node.state, update);
        const ev = { uid, previousState: prev, newState: { ...node.state }, timestamp: new Date().toISOString() };
        EventBus.emit('PATCH_STATE', ev);
        EventBus.emit('PATCH_STATE:' + uid, ev);
        if (IntentSocket.status === 'connected') IntentSocket.send({ type: 'PATCH_STATE', payload: ev });
      },
      focusNode(uid) {
        KillSwitch.assertNotActive();
        if (!_nodes.has(uid)) throw new Error('[HIT] Node not found: ' + uid);
        const node = _nodes.get(uid);
        EventBus.emit('focus:node', { uid, node, timestamp: new Date().toISOString() });
        const el = document.querySelector('[data-hit-uid="' + uid + '"]');
        if (el) GhostHighlight.attach(el, uid);
      },
      async callAction(uid, actionName, params = {}) {
        KillSwitch.assertNotActive();
        if (!_nodes.has(uid)) throw new Error('[HIT] Node not found: ' + uid);
        const node = _nodes.get(uid);
        const action = node.actions.find(a => a.name === actionName);
        if (!action) throw new Error('[HIT] Action not found: ' + actionName);
        if (!node.state.enabled) throw new Error('[HIT] Node disabled: ' + uid);
        EventBus.emit('action:called', { uid, action: actionName, params, timestamp: new Date().toISOString() });
        if (Guardrail.requiresConfirmation(node, action)) {
          const ok = await Guardrail.requestConfirmation(node, action, params);
          if (!ok) throw new Error('[HIT] Action rejected by guardrail');
        }
        this.patchState(uid, { status: 'busy' });
        try {
          let result;
          if (typeof action.handler === 'function') {
            result = await action.handler(params, node);
          } else {
            result = await new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error('[HIT] Action timeout')), 15000);
              EventBus.emit('action:execute', { uid, action: actionName, params, resolve: (v) => { clearTimeout(t); res(v); }, reject: (e) => { clearTimeout(t); rej(e); } });
            });
          }
          this.patchState(uid, { status: 'success' });
          EventBus.emit('action:success', { uid, action: actionName, result, timestamp: new Date().toISOString() });
          return result;
        } catch(err) {
          this.patchState(uid, { status: 'error', errors: [err.message] });
          EventBus.emit('action:error', { uid, action: actionName, error: err.message, timestamp: new Date().toISOString() });
          throw err;
        }
      },
      subscribe(event, cb) { return EventBus.on(event, cb); },
      reset() { _nodes.clear(); EventBus.emit('manager:reset', {}); }
    };
  })();

  // -- HIT.AgentPortal -----------------------------------------------------------
  const AgentPortal = {
    list_nodes(filter = {}) {
      const all = Array.from(Manager.getAll().values());
      return all.filter(n => {
        if (filter.role && n.role !== filter.role) return false;
        if (filter.domain && n.intent.domain !== filter.domain) return false;
        if (filter.uid_prefix && !n.uid.startsWith(filter.uid_prefix)) return false;
        if (filter.visible_only && !n.state.visible) return false;
        if (filter.enabled_only && !n.state.enabled) return false;
        return true;
      });
    },
    inspect_node(uid) { return Manager.getNode(uid); },
    async execute_intent(goal, params = {}) {
      KillSwitch.assertNotActive();
      const parts = goal.split('.');
      const all = Array.from(Manager.getAll().values());
      const candidates = all.filter(n => {
        const { domain, action, object } = n.intent;
        if (parts.length === 3) return domain === parts[0] && action === parts[1] && object === parts[2];
        if (parts.length === 2) return action === parts[0] && object === parts[1];
        return action === parts[0] || object === parts[0];
      }).filter(n => n.state.enabled && n.state.visible);
      if (!candidates.length) throw new Error('[HIT:AgentPortal] No node for intent: ' + goal);
      const target = candidates[0];
      const action = target.actions.find(a => a.name === 'execute' || a.name === parts[parts.length-1]) || target.actions[0];
      if (!action) throw new Error('[HIT:AgentPortal] No action on: ' + target.uid);
      return Manager.callAction(target.uid, action.name, params);
    },
    subscribe_events(cb) { return EventBus.on('*', cb); },
    get_tree() { return Manager.getTree(); }
  };

  // -- HIT Public API ------------------------------------------------------------
  const HIT = {
    version: '1.0.0',
    NodeSchema, Manager, EventBus, IntentSocket, AgentPortal, Guardrail, KillSwitch, GhostHighlight,
    register(uid, config, element) {
      const cfg = { uid, ...config };
      if (element) {
        element.setAttribute('data-hit-uid', uid);
        const r = element.getBoundingClientRect();
        cfg.metadata = { ...cfg.metadata, bounds: { x: r.left, y: r.top, w: r.width, h: r.height } };
      }
      return Manager.register(cfg);
    },
    connect(url) {
      IntentSocket.connect(url);
      if (!this._wired) {
        this._wired = true;
        EventBus.on('socket:CALL_ACTION', async (m) => {
          try {
            const res = await Manager.callAction(m.uid, m.action, m.params || {});
            IntentSocket.send({ type: 'ACTION_RESULT', payload: { uid: m.uid, result: res }});
          } catch(e) {
            IntentSocket.send({ type: 'ACTION_ERROR',  payload: { uid: m.uid, error: e.message }});
          }
        });
        EventBus.on('socket:FOCUS_NODE', m => Manager.focusNode(m.uid));
        EventBus.on('socket:GET_TREE', () => IntentSocket.send({ type: 'TREE_RESPONSE', payload: { tree: Manager.getTree() }}));
        EventBus.on('socket:LIST_NODES', m => IntentSocket.send({ type: 'NODES_RESPONSE', payload: { nodes: AgentPortal.list_nodes(m.filter || {}) }}));
      }
    },
    kill(reason) { KillSwitch.engage(reason); GhostHighlight.detach(); IntentSocket.disconnect(); },
    resume() { KillSwitch.release(); }
  };

  global.HIT = HIT;
  if (typeof module !== 'undefined' && module.exports) module.exports = HIT;

})(typeof window !== 'undefined' ? window : global);

