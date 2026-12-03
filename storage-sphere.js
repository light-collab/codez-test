'use strict';

const sphereCategories = [
    {id: 'system', label: 'Windows system', color: '#cae9ff', note: 'Files in the Windows installation directory.'},
    {id: 'review', label: 'Windows cleanup candidates', color: '#f47e88', note: 'Archived error reports and crash dumps. Keep them if you are troubleshooting Windows.'},
    {id: 'temporary', label: 'Temp and cache', color: '#d3a43c', note: 'Recognized temporary folders and caches.'},
    {id: 'apps', label: 'Installed apps', color: '#70d9a6', note: 'Files in standard app installation folders.'},
    {id: 'other', label: 'Other files', color: '#a6abc9', note: 'Personal files and other paths outside recognized folders.'}
];
const fullTurn = Math.PI * 2;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

function drawCircle(context, x, y, radius, color) {
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, radius, 0, fullTurn);
    context.fill();
}

window.renderStorageSphere = function renderStorageSphere(scan, formatSize) {
    const get = id => document.getElementById(id);
    const canvas = get('sphereCanvas');
    const ctx = canvas.getContext('2d');
    const legend = get('sphereLegend');
    const filePanel = get('sphereFiles');
    const inspector = get('sphereFileDetails');
    const zoomIn = get('sphereZoomIn');
    const zoomOut = get('sphereZoomOut');
    const center = canvas.width / 2;
    const percent = new Intl.NumberFormat(undefined, {style: 'percent', maximumFractionDigits: 1});
    const group = entry => scan.categories[entry.id];
    const fraction = (part, whole) => whole ? part / whole : 0;
    const categoryWithMostBytes = sphereCategories.reduce((top, entry) =>
        group(entry).bytes > group(top).bytes ? entry : top
    );
    let selected = categoryWithMostBytes;
    let selectedFile = null;
    let yaw = 0.08;
    let pitch = -0.12;
    let zoom = 1;
    let drag = null;
    let hitTargets = [];

    get('sphereSummary').textContent =
        `${formatSize(scan.bytes)} · ${scan.seen.toLocaleString()} entries${scan.truncated ? ' · Partial scan' : ''}`;

    // Each category has one hub. Each linked node represents a ranked file.
    const hubs = sphereCategories.map((entry, index) => {
        const angle = -Math.PI / 2 + index * fullTurn / sphereCategories.length;
        const position = {x: 0.62 * Math.cos(angle), y: 0.62 * Math.sin(angle), z: index % 2 ? -0.14 : 0.25};
        const nodes = group(entry).largest.map((file, rank) => {
            const theta = angle + rank * goldenAngle;
            const spread = 0.12 + 0.24 * Math.sqrt((rank + 1) / group(entry).largest.length);
            return {
                x: position.x * 0.96 + Math.cos(theta) * spread,
                y: position.y * 0.96 + Math.sin(theta) * spread,
                z: 0.37 * Math.sin(theta * 1.64),
                file, rank
            };
        });
        return {entry, position, nodes};
    });

    const surface = Array.from({length: 680}, (_, index) => {
        const y = (index + 0.5) / 340 - 1;
        const radius = Math.sqrt(1 - y * y);
        return {x: Math.cos(index * goldenAngle) * radius, y, z: Math.sin(index * goldenAngle) * radius};
    });

    function draw() {
        zoomOut.disabled = zoom <= 0.75;
        zoomIn.disabled = zoom >= 1.45;
        if (!ctx) return;
        const radius = center * 0.85 * zoom;
        const cosYaw = Math.cos(yaw);
        const sinYaw = Math.sin(yaw);
        const cosPitch = Math.cos(pitch);
        const sinPitch = Math.sin(pitch);
        const project = ({x, y, z}) => {
            const horizontal = x * cosYaw - z * sinYaw;
            const forward = x * sinYaw + z * cosYaw;
            const vertical = y * cosPitch - forward * sinPitch;
            const depth = y * sinPitch + forward * cosPitch;
            const perspective = 1 / (1 - depth * 0.18);
            return {x: center + horizontal * radius * perspective, y: center + vertical * radius * perspective, depth, perspective};
        };

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const glow = ctx.createRadialGradient(center * 0.78, center * 0.75, 4, center, center, radius);
        glow.addColorStop(0, '#202b48');
        glow.addColorStop(0.72, '#121a30');
        glow.addColorStop(1, '#101729');
        ctx.globalAlpha = 1;
        drawCircle(ctx, center, center, radius, glow);
        ctx.strokeStyle = '#404b66';
        ctx.lineWidth = 1;
        ctx.stroke();

        for (const point of surface) {
            const projection = project(point);
            ctx.globalAlpha = projection.depth >= 0 ? 0.34 : 0.1;
            drawCircle(ctx, projection.x, projection.y, projection.depth >= 0 ? 1 : 0.65, '#8b9ebf');
        }

        const projections = [];
        for (const {entry, position, nodes} of hubs) {
            const hub = project(position);
            const active = entry === selected;
            projections.push({...hub, entry, radius: 7, active});
            for (const node of nodes) {
                const point = project(node);
                ctx.globalAlpha = active ? 0.48 : 0.16;
                ctx.strokeStyle = entry.color;
                ctx.lineWidth = node.file === selectedFile ? 2 : 0.8;
                ctx.beginPath();
                ctx.moveTo(hub.x, hub.y);
                ctx.lineTo(point.x, point.y);
                ctx.stroke();
                const relative = fraction(node.file.size, group(entry).largest[0].size);
                projections.push({
                    ...point, entry, active, file: node.file, rank: node.rank,
                    radius: (2.3 + 7 * Math.sqrt(relative)) * point.perspective
                });
            }
        }
        projections.sort((a, b) => a.depth - b.depth);
        for (const node of projections) {
            const focused = node.file && node.file === selectedFile;
            ctx.globalAlpha = node.active ? 0.24 : 0.12;
            drawCircle(ctx, node.x, node.y, node.radius + (focused ? 9 : 4), node.entry.color);
            ctx.globalAlpha = node.active ? 1 : 0.62;
            drawCircle(ctx, node.x, node.y, node.radius, node.entry.color);
            if (!node.file || focused) {
                ctx.strokeStyle = '#eff4ff';
                ctx.lineWidth = focused ? 2 : 1;
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
        hitTargets = projections;
    }

    function selectFile(file, rank) {
        selectedFile = file;
        inspector.classList.remove('hidden');
        inspector.dataset.category = selected.id;
        inspector.replaceChildren();
        const title = document.createElement('h4');
        title.textContent = 'Selected file';
        const details = document.createElement('p');
        details.textContent = `${formatSize(file.size)} · Rank ${rank + 1} in ${selected.label} · ${percent.format(fraction(file.size, group(selected).bytes))} of category`;
        const path = document.createElement('p');
        path.className = 'sphere-path';
        path.textContent = file.path;
        inspector.append(title, details, path);
        inspector.scrollIntoView?.({block: 'nearest'});
        for (const button of filePanel.querySelectorAll('button')) {
            button.setAttribute('aria-pressed', String(Number(button.dataset.rank) === rank));
        }
        draw();
    }

    function selectCategory(entry) {
        selected = entry;
        selectedFile = null;
        inspector.classList.add('hidden');
        filePanel.dataset.category = entry.id;
        for (const button of legend.querySelectorAll('button')) {
            button.setAttribute('aria-pressed', String(button.dataset.category === entry.id));
        }
        filePanel.replaceChildren();
        const data = group(entry);
        const heading = document.createElement('h3');
        heading.textContent = entry.label;
        const totals = document.createElement('p');
        totals.className = 'sphere-totals';
        totals.textContent = `${formatSize(data.bytes)} · ${percent.format(fraction(data.bytes, scan.bytes))} · ${data.count.toLocaleString()} files`;
        const note = document.createElement('p');
        note.className = 'sphere-note';
        note.textContent = entry.note;
        filePanel.append(heading, totals, note, inspector);

        if (!data.largest.length) {
            const empty = document.createElement('p');
            empty.textContent = 'No files found in this category.';
            filePanel.append(empty);
        } else {
            const list = document.createElement('ol');
            list.setAttribute('aria-label', 'Largest files first');
            for (const [rank, file] of data.largest.entries()) {
                const row = document.createElement('li');
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.rank = rank;
                button.setAttribute('aria-pressed', 'false');
                const name = document.createElement('span');
                name.textContent = file.path.split(/[\\/]/).at(-1);
                const value = document.createElement('strong');
                value.textContent = formatSize(file.size);
                button.append(name, value);
                button.onclick = () => selectFile(file, rank);
                row.append(button);
                list.append(row);
            }
            filePanel.append(list);
        }
        draw();
    }

    legend.replaceChildren();
    for (const entry of sphereCategories) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.category = entry.id;
        button.className = 'sphere-key';
        const dot = document.createElement('span');
        dot.className = 'sphere-dot';
        dot.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = entry.label;
        const bytes = document.createElement('strong');
        bytes.textContent = formatSize(group(entry).bytes);
        button.append(dot, label, bytes);
        button.onclick = () => selectCategory(entry);
        legend.append(button);
    }

    function changeZoom(delta) {
        zoom = Math.max(0.75, Math.min(1.45, zoom + delta));
        draw();
    }
    zoomIn.onclick = () => changeZoom(0.15);
    zoomOut.onclick = () => changeZoom(-0.15);
    get('sphereReset').onclick = () => {
        yaw = 0.08;
        pitch = -0.12;
        zoom = 1;
        draw();
    };
    canvas.onkeydown = event => {
        const direction = {ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15]}[event.key];
        if (!direction) return;
        event.preventDefault();
        yaw += direction[0];
        pitch += direction[1];
        draw();
    };
    canvas.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0) return;
        canvas.setPointerCapture(event.pointerId);
        drag = {id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0};
    };
    canvas.onpointermove = event => {
        if (drag?.id !== event.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        drag.distance += Math.hypot(dx, dy);
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (drag.distance < 4) return;
        canvas.classList.add('rotating');
        yaw += dx * 0.012;
        pitch += dy * 0.012;
        draw();
    };
    canvas.onpointercancel = () => {
        drag = null;
        canvas.classList.remove('rotating');
    };
    canvas.onpointerup = event => {
        if (drag?.id !== event.pointerId) return;
        const moved = drag.distance >= 4;
        canvas.onpointercancel();
        if (moved) return;
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) * canvas.width / rect.width;
        const y = (event.clientY - rect.top) * canvas.height / rect.height;
        const hit = hitTargets.slice().reverse().find(node => Math.hypot(node.x - x, node.y - y) < Math.max(node.radius + 3, 9));
        if (hit) {
            if (hit.entry !== selected || !hit.file) selectCategory(hit.entry);
            if (hit.file) selectFile(hit.file, hit.rank);
        }
    };
    selectCategory(selected);
};
