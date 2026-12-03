'use strict';

const sphereCategories = [
    {id: 'system', label: 'Windows system', color: '#c0e7ff', note: 'Files under the Windows installation directory.'},
    {id: 'review', label: 'Windows cleanup candidates', color: '#ff7981', note: 'Archived error reports and crash dumps. Review them before removal if you are troubleshooting Windows.'},
    {id: 'temporary', label: 'Temp and cache', color: '#d9a62b', note: 'Known temporary folders, browser caches, and app cache locations.'},
    {id: 'apps', label: 'Installed apps', color: '#60da99', note: 'Files in standard Program Files and per-user installation folders.'},
    {id: 'other', label: 'Other files', color: '#8b9bb7', note: 'Files outside the recognized system, cache, and installation folders.'}
];

window.renderStorageSphere = function renderStorageSphere(scan, formatSize) {
    const canvas = document.getElementById('sphereCanvas');
    const context = canvas.getContext('2d');
    const legend = document.getElementById('sphereLegend');
    const files = document.getElementById('sphereFiles');
    const total = scan.bytes;
    const center = canvas.width / 2;
    const radius = center * 0.86;
    const turn = Math.PI * 2;
    const sector = turn / sphereCategories.length;
    const start = -Math.PI / 2;
    const formatter = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});
    let selected = sphereCategories.reduce((top, entry) =>
        scan.categories[entry.id].bytes > scan.categories[top.id].bytes ? entry : top
    );

    document.getElementById('sphereSummary').textContent =
        `${formatSize(total)} scanned · ${scan.truncated ? 'Partial scan' : 'Logical size'}`;

    function angleCategory(angle) {
        const normalized = (angle - start + turn) % turn;
        return sphereCategories[Math.min(Math.floor(normalized / sector), sphereCategories.length - 1)];
    }

    function draw() {
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        const shade = context.createRadialGradient(center * 0.67, center * 0.54, 12, center, center, radius);
        shade.addColorStop(0, '#142340');
        shade.addColorStop(1, '#070d19');
        context.fillStyle = shade;
        context.beginPath();
        context.arc(center, center, radius, 0, turn);
        context.fill();
        context.strokeStyle = '#283a59';
        context.lineWidth = 1;
        context.stroke();

        for (const [index, entry] of sphereCategories.entries()) {
            const from = start + index * sector;
            context.beginPath();
            context.moveTo(center, center);
            context.arc(center, center, radius, from, from + sector);
            context.closePath();
            context.fillStyle = entry.color;
            context.globalAlpha = entry === selected ? 0.18 : 0.07;
            context.fill();
            context.globalAlpha = 1;
            context.strokeStyle = '#243653';
            context.stroke();
        }

        for (let i = 0; i < 1650; i++) {
            const radial = Math.sqrt((i + 0.5) / 1650);
            const angle = i * Math.PI * (3 - Math.sqrt(5)) % turn;
            const depth = Math.sqrt(1 - radial * radial);
            const entry = angleCategory(angle);
            const group = scan.categories[entry.id];
            const x = center + Math.cos(angle) * radial * radius;
            const y = center + Math.sin(angle) * radial * radius;
            const highlight = i % 53 === 0;
            context.fillStyle = entry.color;
            context.globalAlpha = (group.count ? 1 : 0.23) * (0.22 + depth * 0.67) * (entry === selected ? 1 : 0.66);
            context.beginPath();
            context.arc(x, y, highlight ? 2.7 : 0.55 + depth * 1.05, 0, turn);
            context.fill();
        }
        context.globalAlpha = 1;
    }

    function select(entry) {
        selected = entry;
        const group = scan.categories[entry.id];
        for (const button of legend.querySelectorAll('button')) {
            button.setAttribute('aria-pressed', String(button.dataset.category === entry.id));
        }
        files.replaceChildren();
        const heading = document.createElement('h3');
        heading.textContent = entry.label;
        const totals = document.createElement('p');
        const proportion = total ? group.bytes / total * 100 : 0;
        totals.className = 'sphere-totals';
        totals.textContent = `${formatSize(group.bytes)} · ${formatter.format(proportion)}% of scanned bytes · ${group.count.toLocaleString()} files`;
        const note = document.createElement('p');
        note.className = 'sphere-note';
        note.textContent = entry.note;
        files.append(heading, totals, note);

        if (!group.largest.length) {
            const empty = document.createElement('p');
            empty.textContent = 'No files in this category were found in the scan.';
            files.append(empty);
        } else {
            const list = document.createElement('ol');
            list.setAttribute('aria-label', 'Largest files');
            for (const file of group.largest) {
                const row = document.createElement('li');
                const value = document.createElement('strong');
                value.textContent = formatSize(file.size);
                const path = document.createElement('span');
                path.textContent = file.path;
                row.append(value, path);
                list.append(row);
            }
            files.append(list);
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
        bytes.textContent = formatSize(scan.categories[entry.id].bytes);
        button.append(dot, label, bytes);
        button.onclick = () => select(entry);
        legend.append(button);
    }
    canvas.onclick = event => {
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) * canvas.width / rect.width - center;
        const y = (event.clientY - rect.top) * canvas.height / rect.height - center;
        if (x * x + y * y <= radius * radius) select(angleCategory(Math.atan2(y, x)));
    };
    select(selected);
};
