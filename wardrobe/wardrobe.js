/* Lollipunks 3D wardrobe. Plain WebGL 2, no libraries, nothing from other sites, nothing stored on the visitor's device.
   It loads its first look when the section comes near the screen, one small file per look after that, and it draws only
   while something moves: an idle wardrobe costs nothing.
   wardrobe.js is made from wardrobe.src.js by designs/work/wardrobe/make.py, which fills in the catalog and version. */
(function () {
  'use strict';

  var CATALOG = {"skins":[["Lollipop","Lollipop"],["SpaceCadet","Space Cadet"],["Pumpkin","Pumpkin"],["SirBucket","Sir Bucket"],["Captain","Captain"],["TinCan","Tin Can"],["Chef","Chef"],["Luchador","Luchador"],["DoubleScoop","Double Scoop"],["Boo","Boo"],["Viking","Viking"],["Goldie","Goldie"],["Glitch","Glitch"],["Snowman","Snowman"],["Wizard","Wizard"],["Cactus","Cactus"],["Diver","Diver"],["Disco","Disco"],["Cowboy","Cowboy"],["Jester","Jester"],["Toadstool","Toadstool"]],"heavies":[["BigBopper","Big Bopper"],["CrabClaw","Crab Claw"],["FoamHand","Foam Hand"],["IceFist","Ice Fist"],["Mallet","Mallet"],["MonsterPaw","Monster Paw"],["Quacker","Quacker"],["RoboFist","Robo Fist"],["SpikedGauntlet","Spiked Gauntlet"],["StoneFist","Stone Fist"],["WreckingBall","Wrecking Ball"]],"colours":[["Red",[0.8,0.05,0.05]],["Orange",[1.0,0.35,0.02]],["Yellow",[1.0,0.85,0.05]],["Lime",[0.4,0.9,0.05]],["Green",[0.03,0.5,0.1]],["Teal",[0.02,0.6,0.6]],["Blue",[0.03,0.15,0.9]],["Purple",[0.35,0.05,0.8]],["Pink",[1.0,0.109,0.361]],["White",[0.9,0.9,0.9]]],"hand":[-0.37761,0.71618,0.58694,-0.5248,-0.42527,-0.6972,0.57711,-0.18042,0.82253,-0.03168,0.56784,1.2871]};
  var VERSION = '20261221';
  var root = document.querySelector('[data-wardrobe]');
  if (!root) return;
  var base = root.getAttribute('data-wardrobe');
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ------------------------------------------------------------------ the look files
  var packs = {};

  function load(name) {
    if (!packs[name]) {
      var get = function () {
        return fetch(base + name + '.lpk?v=' + VERSION).then(function (r) {
          if (!r.ok) throw new Error(name + ': ' + r.status);
          return r.arrayBuffer();
        });
      };
      packs[name] = get().catch(function () {                       // one more try, for a shaky connection
        return new Promise(function (go) { setTimeout(go, 700); }).then(get);
      }).then(unpack);
      packs[name].catch(function () { delete packs[name]; });       // a failed download may be tried again
    }
    return packs[name];
  }

  function unpack(buf) {
    var n = new DataView(buf).getUint32(4, true);
    var head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
    function part(key) {
      var p = head.parts[key];
      return p && new Uint8Array(buf, 8 + n + p[0], p[1]);
    }
    var pictures = {};
    ['main', 'mask', 'details', 'glow'].forEach(function (key) {
      var p = part(key);
      if (p) pictures[key] = new Blob([p], { type: 'image/webp' });
    });
    var stream = new Blob([part('geo')]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer().then(function (raw) {
      return { head: head, pictures: pictures, geo: geometry(new Uint8Array(raw), head.verts, head.index) };
    });
  }

  // Undoes pack.py: each stream holds the differences from the value before.
  function geometry(src, verts, count) {
    var at = 0;
    function wide(n) {
      var out = new Int32Array(n), v = 0;
      for (var i = 0; i < n; i++) {
        var z = src[at + i] | (src[at + n + i] << 8);
        v += (z >>> 1) ^ -(z & 1);
        out[i] = v;
      }
      at += 2 * n;
      return out;
    }
    function narrow(n) {
      var out = new Int8Array(n), v = 0;
      for (var i = 0; i < n; i++) { v = (v + src[at + i]) & 255; out[i] = v; }
      at += n;
      return out;
    }
    var x = wide(verts), y = wide(verts), z = wide(verts), nx = narrow(verts), ny = narrow(verts), nz = narrow(verts);
    var ink = narrow(verts), u = wide(verts), v = wide(verts), index = wide(count);
    var out = new DataView(new ArrayBuffer(verts * 16));            // position 6, ink 1, spare 1, normal 3, spare 1, UV 4
    for (var i = 0, o = 0; i < verts; i++, o += 16) {
      out.setInt16(o, x[i], true); out.setInt16(o + 2, y[i], true); out.setInt16(o + 4, z[i], true);
      out.setInt8(o + 6, ink[i]);
      out.setInt8(o + 8, nx[i]); out.setInt8(o + 9, ny[i]); out.setInt8(o + 10, nz[i]);
      out.setUint16(o + 12, u[i], true); out.setUint16(o + 14, v[i], true);
    }
    return { vertices: out.buffer, index: new Uint16Array(index) };
  }

  // ------------------------------------------------------------------ shaders: the game's flat two-tone look
  var VERT = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in float aInk; layout(location=2) in vec3 aNrm; layout(location=3) in vec2 aUv;
  uniform mat4 uLocal; uniform mat4 uTurn; uniform mat4 uView; uniform mat4 uProj; uniform float uGrow; uniform vec2 uRim;
  out vec3 vNrm; out vec3 vEye; out vec2 vUv;
  void main() {
    mat4 m = uTurn * uLocal;
    vec3 n = normalize(mat3(m) * aNrm);
    vec3 p = (m * vec4(aPos * 0.00025, 1.0)).xyz + n * uGrow * aInk;
    vec4 c = uView * vec4(p, 1.0);
    gl_Position = uProj * c;
    vec2 side = (mat3(uView) * n).xy;
    gl_Position.xy += side / max(length(side), 1e-4) * uRim * gl_Position.w;
    vNrm = n; vEye = -(transpose(mat3(uView)) * c.xyz); vUv = aUv / 16384.0;
  }`;
  var FRAG = `#version 300 es
  precision highp float;
  in vec3 vNrm; in vec3 vEye; in vec2 vUv; out vec4 outColour;
  uniform int uMode;                 // 0 flat colour, 1 toon, 2 glass
  uniform vec4 uFlat; uniform vec3 uTint; uniform float uShade; uniform float uShine;
  uniform bool uHasMask; uniform bool uHasGlow; uniform bool uPlain;
  uniform sampler2D uMain; uniform sampler2D uMask; uniform sampler2D uGlow;
  const vec3 KEY = vec3(-0.38461, -0.55943, 0.73425), FILL = vec3(0.79164, -0.52776, 0.30786), RIM = vec3(0.41370, 0.71457, 0.56414);
  vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  void main() {
    if (uMode == 0) { outColour = uFlat; return; }
    vec3 n = normalize(vNrm), e = normalize(vEye);
    if (uMode == 2) {
      float f = abs(dot(n, e)), w = fwidth(f);
      float ring = 1.0 - smoothstep(0.23 - w, 0.23 + w, f);
      float a = mix(0.22, 1.0, ring);
      outColour = vec4(mix(vec3(0.75, 0.90, 1.0), vec3(0.063, 0.063, 0.078), ring) * a, a);
      return;
    }
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    vec3 col = uPlain ? vec3(1.0) : texture(uMain, uv).rgb;
    float mask = uPlain ? 1.0 : (uHasMask ? texture(uMask, uv).r : 0.0);
    col *= mix(vec3(1.0), uTint, mask);
    float l = (3.4 * max(dot(n, KEY), 0.0) + 0.9 * max(dot(n, FILL), 0.0) + 1.6 * max(dot(n, RIM), 0.0)) / 3.14159 + 0.42;
    l /= 1.50225;
    float w = fwidth(l) * 0.8, lit = smoothstep(0.52 - w, 0.52 + w, l);
    float glow = uHasGlow ? texture(uGlow, uv).r : 0.0;
    lit = max(lit, glow);
    col *= mix(vec3(uShade, uShade, uShade * 1.06), vec3(1.0), lit);
    col = mix(col, min(col * 1.5 + 0.06, 1.0), glow);
    if (uShine > 0.0) {
      float s = dot(n, normalize(KEY + e)), sw = fwidth(s);
      float on = uShine * smoothstep(0.06, 0.2, max(col.r, max(col.g, col.b)));      // never over the ink of an eye or a visor
      col = mix(col, vec3(1.0), on * 0.18 * smoothstep(0.955 - sw, 0.955 + sw, s));
      col = mix(col, vec3(1.0), on * 0.8 * smoothstep(0.988 - sw, 0.988 + sw, s));
    }
    outColour = vec4(srgb(col), 1.0);
  }`;

  // ------------------------------------------------------------------ the viewer
  var LAYOUT = [[0, 3, 'SHORT', false, 0], [1, 1, 'UNSIGNED_BYTE', true, 6], [2, 3, 'BYTE', true, 8], [3, 2, 'UNSIGNED_SHORT', false, 12]];
  var INK = [0.063, 0.063, 0.078, 1], WHITE = [1, 1, 1, 1], FOV = 28.8 * Math.PI / 180, START = -0.25;

  function Viewer(canvas) {
    this.canvas = canvas;
    this.yaw = START;                  // radians: how far the model is turned
    this.tilt = 0.09;                 // radians: how high the camera looks from
    this.speed = 0;
    this.goal = null;                 // a turn in progress: {from, to, start, time}
    this.pop = 0;                     // when the last change happened: a small hop
    this.items = {};                  // what is on the graphics card: body, heavy
    this.view = 'fighter';
    this.tint = [1, 0.3, 0.6];
    this.frame = 0;
    this.frames = 0;                  // counted for the performance check
    this.visible = true;
    this.start();
    var self = this;
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); self.gl = null; });
    canvas.addEventListener('webglcontextrestored', function () { self.start(); if (self.onrestore) self.onrestore(); });
  }

  Viewer.prototype.start = function () {
    var gl = this.canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('no WebGL 2');
    var prog = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    });
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    var at = this.at = {};
    ['uLocal', 'uTurn', 'uView', 'uProj', 'uGrow', 'uRim', 'uMode', 'uFlat', 'uTint', 'uShade', 'uShine', 'uHasMask', 'uHasGlow', 'uPlain', 'uMain', 'uMask', 'uGlow']
      .forEach(function (n) { at[n] = gl.getUniformLocation(prog, n); });
    gl.uniform1i(at.uMain, 0); gl.uniform1i(at.uMask, 1); gl.uniform1i(at.uGlow, 2);
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    var n = 64, d = new DataView(new ArrayBuffer((n + 2) * 16));      // the round stage floor: a fan, 62 cm across
    for (var i = 1; i < n + 2; i++) {
      d.setInt16(i * 16, Math.round(2300 * Math.cos(i / n * 2 * Math.PI)), true);
      d.setInt16(i * 16 + 2, Math.round(2300 * Math.sin(i / n * 2 * Math.PI)), true);
    }
    for (i = 0; i < n + 2; i++) d.setInt8(i * 16 + 10, 127);
    this.floor = gl.createVertexArray();
    gl.bindVertexArray(this.floor);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, d.buffer, gl.STATIC_DRAW);
    LAYOUT.forEach(function (a) { gl.enableVertexAttribArray(a[0]); gl.vertexAttribPointer(a[0], a[1], gl[a[2]], a[3], 16, a[4]); });
    gl.bindVertexArray(null);
    this.gl = gl;
    this.items = {};
  };

  Viewer.prototype.texture = function (blob) {
    var gl = this.gl, aniso = this.aniso;
    return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(function (im) {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      im.close();
      return t;
    });
  };

  // Puts a look on the graphics card. The old one stays on screen until the new one is complete.
  Viewer.prototype.build = function (pack) {
    var self = this, gl = this.gl, keys = Object.keys(pack.pictures);
    if (!gl) return Promise.reject(new Error('lost'));
    return Promise.all(keys.map(function (k) { return self.texture(pack.pictures[k]); })).then(function (tex) {
      var item = { head: pack.head, tex: {}, vao: gl.createVertexArray(), buffers: [gl.createBuffer(), gl.createBuffer()] };
      keys.forEach(function (k, i) { item.tex[k] = tex[i]; });
      gl.bindVertexArray(item.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, item.buffers[0]);
      gl.bufferData(gl.ARRAY_BUFFER, pack.geo.vertices, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, item.buffers[1]);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, pack.geo.index, gl.STATIC_DRAW);
      LAYOUT.forEach(function (a) { gl.enableVertexAttribArray(a[0]); gl.vertexAttribPointer(a[0], a[1], gl[a[2]], a[3], 16, a[4]); });
      gl.bindVertexArray(null);
      return item;
    });
  };

  Viewer.prototype.put = function (slot, item) {
    this.drop(this.items[slot]);
    this.items[slot] = item;
  };

  // Takes a look off the graphics card.
  Viewer.prototype.drop = function (item) {
    var gl = this.gl;
    if (!item || !gl) return;
    Object.keys(item.tex).forEach(function (k) { gl.deleteTexture(item.tex[k]); });
    item.buffers.forEach(function (b) { gl.deleteBuffer(b); });
    gl.deleteVertexArray(item.vao);
  };

  function identity() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }

  Viewer.prototype.draw = function () {
    var gl = this.gl, at = this.at, c = this.canvas;
    if (!gl || gl.isContextLost() || !c.width) return;
    this.frames++;
    var alone = this.view === 'weapon' && this.items.heavy;
    var body = this.items.body, heavy = this.items.heavy, centre = [0, 0, 1.08], dist = 5.35, local = identity(), grow = 0.011;
    var aspect = c.width / c.height;
    if (alone) {
      var lo = heavy.head.lo, hi = heavy.head.hi;
      var mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      local = [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, -mid[1], mid[0], -mid[2], 1];     // knuckles towards the visitor, centred
      centre = [0, 0, 0];
      dist = 0.47 / Math.sin(FOV / 2) / Math.min(1, aspect);
      grow = 0.007;
    } else if (aspect < 0.83) dist *= 0.83 / aspect;                 // a narrow stage keeps the fists in the picture
    var hop = 1;
    if (this.pop && !calm.matches) {
      var k = (performance.now() - this.pop) / 260;
      if (k < 1) hop = 1 + 0.06 * Math.sin(k * Math.PI) * (1 - k * 0.5); else this.pop = 0;
    } else this.pop = 0;
    var s = Math.sin(this.yaw), o = Math.cos(this.yaw), up = Math.sin(this.tilt), fl = Math.cos(this.tilt);
    var turn = [o * hop, s * hop, 0, 0, -s * hop, o * hop, 0, 0, 0, 0, hop, 0, 0, 0, 0, 1];
    var view = [1, 0, 0, 0, 0, up, -fl, 0, 0, fl, up, 0, 0, 0, 0, 1];
    view[12] = -centre[0];
    view[13] = -(centre[1] * up + centre[2] * fl);
    view[14] = -(-centre[1] * fl + centre[2] * up) - dist;
    var f = 1 / Math.tan(FOV / 2), near = dist * 0.3, far = dist * 2;
    var proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];

    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(at.uTurn, false, turn);
    gl.uniformMatrix4fv(at.uView, false, view);
    gl.uniformMatrix4fv(at.uProj, false, proj);
    gl.uniform3fv(at.uTint, this.tint);
    var list = alone ? [[heavy, local]] : [];
    if (!alone && body) list.push([body, identity()]);
    if (!alone && heavy) list.push([heavy, HAND]);

    function each(fn) {
      list.forEach(function (it) {
        gl.uniformMatrix4fv(at.uLocal, false, it[1]);
        gl.bindVertexArray(it[0].vao);
        fn(it[0]);
      });
    }
    function run(r) { gl.drawElements(gl.TRIANGLES, r[2], gl.UNSIGNED_SHORT, r[1] * 2); }

    // 1. the stage floor, then the sticker's white rim, behind everything
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.uniform1i(at.uMode, 0);
    if (!alone) {
      gl.bindVertexArray(this.floor);
      [[1.12, WHITE], [1.075, INK], [1, [1, 0.824, 0.247, 1]]].forEach(function (r) {
        gl.uniformMatrix4fv(at.uLocal, false, [r[0], 0, 0, 0, 0, r[0], 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
        gl.uniform4fv(at.uFlat, r[1]);
        gl.uniform1f(at.uGrow, 0);
        gl.uniform2f(at.uRim, 0, 0);
        gl.drawArrays(gl.TRIANGLE_FAN, 0, 66);
      });
    }
    gl.uniform4fv(at.uFlat, WHITE);
    gl.uniform1f(at.uGrow, grow);
    var px = 0.0075 * c.height;
    gl.uniform2f(at.uRim, 2 * px / c.width, 2 * px / c.height);
    each(function (it) { gl.drawElements(gl.TRIANGLES, it.head.index, gl.UNSIGNED_SHORT, 0); });
    gl.uniform2f(at.uRim, 0, 0);

    // 2. the surfaces
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.uniform1i(at.uMode, 1);
    gl.uniform1f(at.uGrow, 0);
    each(function (it) {
      var weapon = !it.tex.details;
      it.head.runs.forEach(function (r) {
        if (!weapon && r[0] === 2) return;                          // glass comes last
        var plain = weapon && r[0] === 1;                           // the weapon's band is pure player colour
        gl.uniform1i(at.uPlain, plain);
        gl.uniform1i(at.uHasMask, !weapon && r[0] === 0);
        gl.uniform1i(at.uHasGlow, !!it.tex.glow && r[0] === 0);
        gl.uniform1f(at.uShade, weapon ? (plain ? 0.60 : 0.66) : (r[0] ? 0.72 : 0.60));
        gl.uniform1f(at.uShine, it.head.shine || 0);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, it.tex.glow || null);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, it.tex.mask || null);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (!weapon && r[0] === 1 ? it.tex.details : it.tex.main));
        run(r);
      });
    });

    // 3. the ink line: the shape again, a little bigger, seen from the inside
    gl.cullFace(gl.FRONT);
    gl.uniform1i(at.uMode, 0);
    gl.uniform4fv(at.uFlat, INK);
    gl.uniform1f(at.uGrow, grow);
    each(function (it) { it.head.runs.forEach(function (r) { if (!it.tex.details || r[0] !== 2) run(r); }); });

    // 4. glass
    gl.cullFace(gl.BACK);
    gl.uniform1i(at.uMode, 2);
    gl.uniform1f(at.uGrow, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    each(function (it) { if (it.tex.details) it.head.runs.forEach(function (r) { if (r[0] === 2) run(r); }); });
    gl.bindVertexArray(null);
  };

  // Draws once, and again only while something is still moving.
  Viewer.prototype.need = function () {
    if (this.frame || !this.visible) return;
    var self = this;
    this.frame = requestAnimationFrame(function (now) {
      self.frame = 0;
      var moving = self.step(now);
      self.draw();
      if (moving || self.pop) self.need();
    });
  };

  Viewer.prototype.step = function (now) {
    var dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.goal) {
      var g = this.goal, k = Math.min(1, (performance.now() - g.start) / g.time), e = 1 - Math.pow(1 - k, 3);
      this.yaw = g.from + (g.to - g.from) * e;
      if (k >= 1) this.goal = null;
      return true;
    }
    if (this.held || Math.abs(this.speed) < 0.05) {
      if (!this.held) { if (this.speed && this.onstop) this.onstop(); this.speed = 0; this.last = 0; }
      return false;
    }
    this.yaw += this.speed * dt;
    this.speed *= Math.exp(-3.2 * dt);
    return true;
  };

  Viewer.prototype.turnTo = function (yaw, time) {
    this.speed = 0;
    if (calm.matches || !time) { this.goal = null; this.yaw = yaw; } else this.goal = { from: this.yaw, to: yaw, start: performance.now(), time: time };
    this.need();
  };

  Viewer.prototype.resize = function () {
    var c = this.canvas, k = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k);
    if (w && h && (w !== c.width || h !== c.height)) { c.width = w; c.height = h; this.need(); }
  };

  // ------------------------------------------------------------------ the page around it
  var HAND = (function (h) { return [h[0], h[4], h[8], 0, h[1], h[5], h[9], 0, h[2], h[6], h[10], 0, h[3], h[7], h[11], 1]; })(CATALOG.hand);
  var stage = root.querySelector('.stage'), canvas = root.querySelector('canvas'), title = root.querySelector('.look-name'), note = root.querySelector('.look-note');
  var state = { skin: 'Lollipop', heavy: 'BigBopper', colour: 8, view: 'fighter' }, viewer = null, ticket = 0, live = false;

  function nameOf(list, id) { return (list.find(function (x) { return x[0] === id; }) || [0, ''])[1]; }
  function css(rgb) {
    return 'rgb(' + rgb.map(function (c) { return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }).join(',') + ')';
  }

  function radios(host, group, options, chosen) {
    var frag = document.createElement('div');
    frag.className = 'pick-list';
    options.forEach(function (o) {
      var label = document.createElement('label'), input = document.createElement('input'), art = document.createElement('span'), text = document.createElement('span');
      input.type = 'radio'; input.name = 'wardrobe-' + group; input.value = o.id; input.checked = o.id === chosen;
      art.className = 'pick-art'; text.className = 'pick-name'; text.textContent = o.name;
      if (o.tile != null) { art.style.backgroundPosition = (o.tile % 8) * 100 / 7 + '% ' + Math.floor(o.tile / 8) * 100 / 4 + '%'; art.classList.add('pick-tile'); }
      if (o.colour) art.style.backgroundColor = o.colour;
      label.append(input, art, text);
      if (o.pack) {
        var warm = function () { if (live) load(o.pack).catch(function () {}); };       // fetch it while the pointer is on its way
        label.addEventListener('pointerenter', warm);
      }
      frag.append(label);
    });
    host.append(frag);
    host.addEventListener('change', function (e) { pick(group, e.target.value); });
  }

  function describe() {
    var skin = nameOf(CATALOG.skins, state.skin), heavy = state.heavy && nameOf(CATALOG.heavies, state.heavy);
    var alone = state.view === 'weapon' && heavy;
    title.textContent = alone ? heavy : skin;
    note.textContent = alone ? 'Heavy weapon' : (heavy ? 'with the ' + heavy : 'with bare fists');
    canvas.setAttribute('aria-label', 'Turn the ' + (alone ? heavy : skin));
    root.querySelectorAll('[data-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-view') === state.view));
      b.disabled = b.getAttribute('data-view') === 'weapon' && !state.heavy;
    });
  }

  function pick(group, value) {
    if (!live) {                                     // still waiting for the visitor's OK to download: a pick is one
      state[group] = group === 'colour' ? +value : (value === 'none' ? null : value);
      stage.classList.remove('waiting');
      return open();
    }
    if (group === 'colour') { state.colour = +value; viewer.tint = CATALOG.colours[state.colour][1]; viewer.need(); return; }
    state[group] = value === 'none' ? null : value;
    if (group === 'heavy' && !state.heavy) state.view = 'fighter';
    if (group === 'skin') state.view = 'fighter';
    dress();
  }

  // Loads what the state asks for and puts it on. A newer pick makes an older one give up.
  function dress(first) {
    var mine = ++ticket, want = { body: state.skin, heavy: state.heavy && 'Heavy_' + state.heavy };
    stage.classList.add('busy');
    return Promise.all(['body', 'heavy'].map(function (slot) {
      var name = want[slot], now = viewer.items[slot];
      if (!name) return null;
      if (now && now.name === name) return now;
      return load(name).then(function (p) { return viewer.build(p); }).then(function (item) { item.name = name; return item; });
    })).then(function (got) {
      if (mine !== ticket) {                                         // too late: something newer was picked meanwhile
        got.forEach(function (item) { if (item && item !== viewer.items.body && item !== viewer.items.heavy) viewer.drop(item); });
        return;
      }
      ['body', 'heavy'].forEach(function (slot, i) { if (viewer.items[slot] !== got[i]) viewer.put(slot, got[i]); });
      if (viewer.view !== state.view) face();
      if (!first) viewer.pop = performance.now();
      stage.classList.remove('busy');
      stage.classList.add('ready');
      describe();
      viewer.need();
    }).catch(function (e) {
      if (mine !== ticket) return;
      stage.classList.remove('busy');
      note.textContent = 'That look didn\'t load. Check your connection and pick it again.';
      if (window.console) console.warn('Wardrobe:', e);
    });
  }

  function controls() {
    var held = null;
    canvas.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      held = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      viewer.held = true; viewer.goal = null; viewer.speed = 0;
      canvas.setPointerCapture(e.pointerId);
      stage.classList.add('held', 'used');
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!held) return;
      var turn = (e.clientX - held.x) * 0.011, dt = Math.max(1, e.timeStamp - held.t) / 1000;
      viewer.yaw += turn;
      if (e.pointerType === 'mouse') viewer.tilt = Math.max(-0.12, Math.min(0.75, viewer.tilt + (e.clientY - held.y) * 0.006));
      viewer.speed = 0.6 * viewer.speed + 0.4 * Math.max(-7, Math.min(7, turn / dt));
      held = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      viewer.need();
    });
    ['pointerup', 'pointercancel'].forEach(function (n) {
      canvas.addEventListener(n, function (e) {
        if (!held) return;
        if (calm.matches || e.timeStamp - held.t > 80) viewer.speed = 0;
        held = null; viewer.held = false; viewer.last = 0;
        stage.classList.remove('held');
        say(); viewer.need();
      });
    });
    canvas.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (d) { e.preventDefault(); nudge(d * Math.PI / 12, 160); } else if (e.key === 'Home') { e.preventDefault(); viewer.tilt = 0.09; viewer.turnTo(START, 300); }
    });
    root.querySelectorAll('[data-turn]').forEach(function (b) {
      b.addEventListener('click', function () { nudge(+b.getAttribute('data-turn') * Math.PI / 4, 320); });
    });
    root.querySelectorAll('[data-view]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.view = b.getAttribute('data-view');
        face();
        viewer.pop = performance.now();
        describe();
        viewer.need();
      });
    });
  }
  // Shows the chosen view from its best side.
  function face() {
    var weapon = state.view === 'weapon';
    viewer.goal = null; viewer.speed = 0;
    viewer.view = state.view;
    viewer.yaw = weapon ? -0.7 : START;
    viewer.tilt = weapon ? 0.25 : 0.09;
    say();
  }
  function nudge(by, time) {
    stage.classList.add('used');
    viewer.turnTo((viewer.goal ? viewer.goal.to : viewer.yaw) + by, time);
    say();
  }
  function say() {
    var deg = Math.round((viewer.goal ? viewer.goal.to : viewer.yaw) * 180 / Math.PI);
    deg = ((deg % 360) + 360) % 360;
    canvas.setAttribute('aria-valuenow', deg);
    canvas.setAttribute('aria-valuetext', deg + ' degrees');
  }

  // No WebGL 2 (or a very old browser): show the sticker sheet from the page's <noscript> instead.
  function fallback(why) {
    var sheet = root.parentNode.querySelector('noscript');
    if (sheet) root.after.apply(root, new DOMParser().parseFromString(sheet.textContent, 'text/html').body.childNodes);
    root.hidden = true;
    if (window.console) console.info('Wardrobe: no 3D here (' + why + ')');
  }

  function open() {
    if (live) return;
    live = true;
    try {
      viewer = new Viewer(canvas);
    } catch (e) { return fallback(e.message); }
    root.viewer = viewer;
    root.classList.add('live');
    viewer.tint = CATALOG.colours[state.colour][1];
    viewer.onrestore = function () { dress(true); };
    viewer.onstop = say;
    controls(); say();
    new ResizeObserver(function () { viewer.resize(); }).observe(canvas);
    viewer.resize();
    new IntersectionObserver(function (es) {
      viewer.visible = es[es.length - 1].isIntersecting;
      if (viewer.visible) viewer.need();
    }).observe(canvas);
    dress(true);
  }

  if (!window.WebGL2RenderingContext || !window.DecompressionStream || !window.createImageBitmap) return fallback('browser too old');
  root.hidden = false;
  root.pick = function (group, value) {              // used by the thumbnail maker and the checks
    if (group === 'view') { state.view = value; return dress(true); }
    if (group === 'colour') { state.colour = value; viewer.tint = CATALOG.colours[value][1]; return Promise.resolve(); }
    state[group] = value;
    return dress(true);
  };
  radios(root.querySelector('[data-list="skin"]'), 'skin', CATALOG.skins.map(function (s, i) { return { id: s[0], name: s[1], tile: i, pack: s[0] }; }), state.skin);
  radios(root.querySelector('[data-list="heavy"]'), 'heavy', CATALOG.heavies.map(function (h, i) {
    return { id: h[0], name: h[1], tile: CATALOG.skins.length + i, pack: 'Heavy_' + h[0] };
  }).concat([{ id: 'none', name: 'Bare fists', tile: CATALOG.skins.length + CATALOG.heavies.length }]), state.heavy);
  radios(root.querySelector('[data-list="colour"]'), 'colour', CATALOG.colours.map(function (c, i) { return { id: String(i), name: c[0], colour: css(c[1]) }; }), String(state.colour));
  describe();
  if (navigator.connection && navigator.connection.saveData) {        // the visitor asked for less data: wait for a click
    stage.classList.add('waiting');
    root.querySelector('.stage-open').addEventListener('click', function () { stage.classList.remove('waiting'); open(); });
  } else {
    new IntersectionObserver(function (es, me) {
      if (es.some(function (e) { return e.isIntersecting; })) { me.disconnect(); open(); }
    }, { rootMargin: '400px' }).observe(root);
  }
})();
