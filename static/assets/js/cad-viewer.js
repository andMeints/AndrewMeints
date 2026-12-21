/* Local, dependency-free STL preview. Original mesh coordinates are never changed on disk. */
(() => {
  "use strict";

  const maxTriangles = 1000000;
  const vertexShader = `
    attribute vec3 position;
    attribute vec3 normal;
    uniform mat3 rotation;
    uniform vec2 scale;
    uniform vec2 pan;
    varying vec3 viewNormal;
    void main() {
      vec3 p = rotation * position;
      viewNormal = rotation * normal;
      gl_Position = vec4(p.xy * scale + pan, -p.z * 0.5, 1.0);
    }`;
  const fragmentShader = `
    precision mediump float;
    varying vec3 viewNormal;
    void main() {
      vec3 n = normalize(viewNormal);
      vec3 key = normalize(vec3(-0.4, 0.65, 0.85));
      vec3 fill = normalize(vec3(0.8, -0.2, 0.5));
      float light = 0.28 + 0.58 * max(dot(n, key), 0.0)
                        + 0.14 * max(dot(n, fill), 0.0);
      gl_FragColor = vec4(vec3(0.75, 0.80, 0.86) * light, 1.0);
    }`;

  function stlVertices(buffer) {
    if (buffer.byteLength < 15) throw new Error("The STL is empty.");
    const view = new DataView(buffer);
    const count = buffer.byteLength >= 84 ? view.getUint32(80, true) : 0;
    if (count > 0 && buffer.byteLength === 84 + count * 50) {
      if (count > maxTriangles) throw new Error("This mesh exceeds the preview size limit.");
      const vertices = new Float32Array(count * 9);
      for (let face = 0; face < count; face++) {
        const offset = 84 + face * 50 + 12;
        for (let i = 0; i < 9; i++) vertices[face * 9 + i] = view.getFloat32(offset + i * 4, true);
      }
      return vertices;
    }
    const text = new TextDecoder().decode(buffer);
    if (!/^\s*solid\b/i.test(text)) throw new Error("The file is not a valid STL.");
    const values = [];
    for (const match of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) {
      values.push(Number(match[1]), Number(match[2]), Number(match[3]));
      if (values.length > maxTriangles * 9) throw new Error("This mesh exceeds the preview size limit.");
    }
    if (!values.length || values.length % 9) throw new Error("The STL has incomplete triangles.");
    return new Float32Array(values);
  }

  function meshData(buffer) {
    const vertices = stlVertices(buffer);
    const minimum = [Infinity, Infinity, Infinity];
    const maximum = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vertices.length; i++) {
      const value = vertices[i];
      const axis = i % 3;
      if (!Number.isFinite(value)) throw new Error("The STL has invalid vertex coordinates.");
      minimum[axis] = Math.min(minimum[axis], value);
      maximum[axis] = Math.max(maximum[axis], value);
    }
    const center = minimum.map((value, axis) => (value + maximum[axis]) / 2);
    let radius = 0;
    for (let i = 0; i < vertices.length; i += 3) {
      radius = Math.max(radius, Math.hypot(vertices[i] - center[0],
        vertices[i + 1] - center[1], vertices[i + 2] - center[2]));
    }
    if (!(radius > 0) || !Number.isFinite(radius)) throw new Error("The mesh has no visible extent.");

    for (let i = 0; i < vertices.length; i++) {
      vertices[i] = (vertices[i] - center[i % 3]) / radius;
    }
    const normals = new Float32Array(vertices.length);
    for (let i = 0; i < vertices.length; i += 9) {
      const ax = vertices[i + 3] - vertices[i];
      const ay = vertices[i + 4] - vertices[i + 1];
      const az = vertices[i + 5] - vertices[i + 2];
      const bx = vertices[i + 6] - vertices[i];
      const by = vertices[i + 7] - vertices[i + 1];
      const bz = vertices[i + 8] - vertices[i + 2];
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      const length = Math.hypot(nx, ny, nz);
      const normal = length > 0 ? [nx / length, ny / length, nz / length] : [0, 0, 1];
      for (let vertex = 0; vertex < 3; vertex++) normals.set(normal, i + vertex * 3);
    }
    return { vertices, normals, triangleCount: vertices.length / 9 };
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      throw new Error("The browser could not prepare the 3D shader.");
    }
    return shader;
  }

  function renderer(canvas) {
    const gl = canvas.getContext("webgl", { alpha: false, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL is not available in this browser.");
    const program = gl.createProgram();
    const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexShader);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentShader);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("The browser could not start the 3D renderer.");
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    const positionBuffer = gl.createBuffer();
    const normalBuffer = gl.createBuffer();
    const positionLocation = gl.getAttribLocation(program, "position");
    const normalLocation = gl.getAttribLocation(program, "normal");
    const rotationLocation = gl.getUniformLocation(program, "rotation");
    const scaleLocation = gl.getUniformLocation(program, "scale");
    const panLocation = gl.getUniformLocation(program, "pan");
    let vertexCount = 0;

    function upload(mesh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(positionLocation);
      gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(normalLocation);
      gl.vertexAttribPointer(normalLocation, 3, gl.FLOAT, false, 0, 0);
      vertexCount = mesh.vertices.length / 3;
    }

    function draw(view) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const density = Math.min(2, window.devicePixelRatio || 1);
      const pixelsWide = Math.round(width * density);
      const pixelsHigh = Math.round(height * density);
      if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
        canvas.width = pixelsWide;
        canvas.height = pixelsHigh;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.09, 0.115, 0.16, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!vertexCount) return;
      const yawCos = Math.cos(view.yaw);
      const yawSin = Math.sin(view.yaw);
      const pitchCos = Math.cos(view.pitch);
      const pitchSin = Math.sin(view.pitch);
      gl.uniformMatrix3fv(rotationLocation, false, new Float32Array([
        yawCos, pitchSin * yawSin, -pitchCos * yawSin,
        0, pitchCos, pitchSin,
        yawSin, -pitchSin * yawCos, pitchCos * yawCos
      ]));
      const aspect = width / height;
      gl.uniform2f(scaleLocation, view.zoom * Math.min(1, 1 / aspect), view.zoom * Math.min(1, aspect));
      gl.uniform2f(panLocation, view.panX, view.panY);
      gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
    }

    return { upload, draw, clear: () => { vertexCount = 0; } };
  }

  function connect(viewer) {
    const interfaceBox = viewer.querySelector(".cad-interface");
    const canvas = viewer.querySelector(".cad-canvas");
    const select = viewer.querySelector("[data-model-select]");
    const status = viewer.querySelector("[data-cad-status]");
    const controls = [...viewer.querySelectorAll("[data-cad-action]")];
    const panButton = viewer.querySelector('[data-cad-action="pan"]');
    const points = new Map();
    const view = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 };
    let screen = null;
    let controller = null;
    let loaded = false;
    let panMode = false;
    let requested = false;
    let frame = 0;
    interfaceBox.hidden = false;

    function enableControls(enabled) {
      for (const button of controls) button.disabled = !enabled;
    }

    function render() {
      if (!screen || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        screen.draw(view);
      });
    }

    function reset() {
      Object.assign(view, { yaw: 0.65, pitch: -0.3, zoom: 0.79, panX: 0, panY: 0 });
      panMode = false;
      panButton.setAttribute("aria-pressed", "false");
      render();
    }

    function zoomBy(multiplier) {
      view.zoom = Math.max(0.18, Math.min(6, view.zoom * multiplier));
      render();
    }

    function rotate(dx, dy) {
      view.yaw = (view.yaw + dx * 0.012) % (Math.PI * 2);
      view.pitch = Math.max(-1.55, Math.min(1.55, view.pitch + dy * 0.012));
      render();
    }

    function pan(dx, dy) {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      view.panX += 2 * dx / canvas.clientWidth;
      view.panY -= 2 * dy / canvas.clientHeight;
      render();
    }

    async function load() {
      requested = true;
      enableControls(false);
      loaded = false;
      if (controller) controller.abort();
      const request = new AbortController();
      controller = request;
      const option = select.selectedOptions[0];
      if (!option) return;
      status.textContent = "Loading " + option.textContent + "…";
      try {
        if (!screen) screen = renderer(canvas);
        screen.clear();
        reset();
        const response = await fetch(option.value, { signal: request.signal, credentials: "same-origin" });
        if (!response.ok) throw new Error("The model file could not be loaded.");
        const mesh = meshData(await response.arrayBuffer());
        if (controller !== request) return;
        screen.upload(mesh);
        loaded = true;
        enableControls(true);
        render();
        status.textContent = "Ready: " + option.textContent + ". " + option.dataset.units + ".";
      } catch (error) {
        if (error.name === "AbortError" || controller !== request) return;
        status.textContent = "3D preview unavailable. " + error.message + " Model downloads are available below.";
      }
    }

    for (const button of controls) {
      button.addEventListener("click", () => {
        switch (button.dataset.cadAction) {
          case "zoom-in": zoomBy(1.25); break;
          case "zoom-out": zoomBy(0.8); break;
          case "reset": reset(); break;
          case "pan":
            panMode = !panMode;
            panButton.setAttribute("aria-pressed", String(panMode));
            break;
        }
      });
    }

    select.addEventListener("change", load);
    if (select.options.length === 1) {
      select.hidden = true;
      const modelName = document.createElement("span");
      modelName.textContent = select.selectedOptions[0].textContent;
      select.parentElement.append(modelName);
    }

    canvas.addEventListener("pointerdown", event => {
      if (!loaded || (event.button !== 0 && event.button !== 2)) return;
      canvas.focus({ preventScroll: true });
      points.set(event.pointerId, { x: event.clientX, y: event.clientY, pan: panMode || event.button === 2 });
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    canvas.addEventListener("pointermove", event => {
      if (!loaded || !points.has(event.pointerId)) return;
      const previous = points.get(event.pointerId);
      const oldPair = [...points.values()].slice(0, 2);
      const current = { ...previous, x: event.clientX, y: event.clientY };
      points.set(event.pointerId, current);
      if (points.size >= 2) {
        const newPair = [...points.values()].slice(0, 2);
        const distance = pair => Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        const oldDistance = distance(oldPair);
        if (oldDistance > 0) zoomBy(distance(newPair) / oldDistance);
        pan((newPair[0].x + newPair[1].x - oldPair[0].x - oldPair[1].x) / 2,
            (newPair[0].y + newPair[1].y - oldPair[0].y - oldPair[1].y) / 2);
      } else if (previous.pan) {
        pan(current.x - previous.x, current.y - previous.y);
      } else {
        rotate(current.x - previous.x, current.y - previous.y);
      }
      event.preventDefault();
    });
    for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
      canvas.addEventListener(eventName, event => points.delete(event.pointerId));
    }
    canvas.addEventListener("contextmenu", event => event.preventDefault());
    canvas.addEventListener("wheel", event => {
      if (!loaded || document.activeElement !== canvas) return;
      zoomBy(Math.exp(-event.deltaY * 0.002));
      event.preventDefault();
    }, { passive: false });
    canvas.addEventListener("keydown", event => {
      if (!loaded) return;
      const movement = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] };
      if (movement[event.key]) {
        const [dx, dy] = movement[event.key];
        if (event.shiftKey) pan(dx, dy);
        else rotate(dx, dy);
      } else if (event.key === "+" || event.key === "=") zoomBy(1.25);
      else if (event.key === "-") zoomBy(0.8);
      else if (event.key === "Home" || event.key.toLowerCase() === "r") reset();
      else return;
      event.preventDefault();
    });
    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      loaded = false;
      enableControls(false);
      status.textContent = "The 3D renderer stopped. Reload the page to restore the viewer, or use the download links below.";
    });

    enableControls(false);
    reset();
    if ("ResizeObserver" in window) new ResizeObserver(render).observe(canvas);
    else window.addEventListener("resize", render);
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect();
          if (!requested) load();
        }
      }, { rootMargin: "160px" });
      observer.observe(viewer);
      canvas.addEventListener("focus", () => {
        if (!requested) load();
      });
    } else load();
  }

  document.querySelectorAll("[data-cad-viewer]").forEach(connect);
})();
