// Con la strategia network-first per i file locali NON serve più cambiare
// questo nome a ogni modifica di js/*.js, index.html o style.css: basta pubblicare.
// Incrementalo solo se cambi l'elenco delle risorse precaricate qui sotto
// (per esempio se aggiungi o rinomini un file in js/).
const CACHE_NAME = 'medicinepro-cache-v36';

// Tempo massimo di attesa della rete per i file locali prima di usare la cache
const NETWORK_TIMEOUT_MS = 4000;

// 1. Risorse locali (obbligatorie: se manca una di queste l'installazione fallisce)
const localUrls = [
    './',
    './index.html',
    './manifest.json',
    './style.css',
    './tailwind.css',
    // Codice dell'app (stesso elenco e ordine di index.html)
    './js/config.js',
    './js/core.js',
    './js/profiles.js',
    './js/medications.js',
    './js/therapy.js',
    './js/drug-database.js',
    './js/camera.js',
    './js/stock.js',
    './js/doctor.js',
    './js/health.js',
    './js/reminders.js',
    './js/push.js',
    './js/backup.js',
    './js/contacts.js',
    './js/main.js',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/badge-96.png',
    './icons/apple-touch-icon.png'
];

// 2. Risorse esterne (CDN): scaricate in modalità 'no-cors', best-effort
const externalUrls = [
    'https://cdn.jsdelivr.net/npm/idb-keyval@6.3.0/dist/umd.js',
    'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth-compat.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore-compat.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;700&display=swap'
];

// Host che NON devono mai passare dalla cache (dati live, login, AI)
const BYPASS_HOSTS = [
    'firestore.googleapis.com',
    'identitytoolkit.googleapis.com',
    'securetoken.googleapis.com',
    'generativelanguage.googleapis.com',
    'firebaseapp.com',
    'firebaseinstallations.googleapis.com'
];

// FASE DI INSTALLAZIONE
self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);

        // File locali: scaricati saltando la cache HTTP del browser
        await cache.addAll(localUrls.map(url => new Request(url, { cache: 'reload' })));

        // File esterni: un errore su uno non blocca l'installazione
        await Promise.all(externalUrls.map(async url => {
            try {
                const response = await fetch(new Request(url, { mode: 'no-cors' }));
                await cache.put(url, response);
            } catch (err) {
                console.log('[Service Worker] Errore salvataggio CDN:', url, err);
            }
        }));

        await self.skipWaiting();
    })());
});

// FASE DI ATTIVAZIONE (pulizia vecchie cache)
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(
            names
                .filter(name => name !== CACHE_NAME)
                .map(name => {
                    console.log('[Service Worker] Rimuovo vecchia cache:', name);
                    return caches.delete(name);
                })
        );
        await self.clients.claim();
    })());
});

// Una risposta è salvabile se è valida (200) o opaca (CDN no-cors)
function isCacheable(response) {
    return response && (response.ok || response.type === 'opaque');
}

async function putInCache(request, response) {
    try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response);
    } catch (err) {
        console.log('[Service Worker] Impossibile salvare in cache:', request.url, err);
    }
}

// File locali: prima la rete (versione sempre aggiornata), cache se offline/lenta
async function networkFirst(event) {
    const request = event.request;
    const isNavigation = request.mode === 'navigate';

    let cacheUpdate = Promise.resolve();
    const networkPromise = fetch(request, { cache: 'no-cache' }).then(response => {
        if (isCacheable(response)) {
            cacheUpdate = putInCache(isNavigation ? './index.html' : request, response.clone());
        }
        return response;
    });
    // Registrato subito (in modo sincrono) così il SW resta vivo finché la cache è aggiornata
    event.waitUntil(networkPromise.then(() => cacheUpdate, () => {}));

    const fromCache = async () => {
        const cached = await caches.match(request, { ignoreSearch: isNavigation });
        if (cached) return cached;
        if (isNavigation) return caches.match('./index.html');
        return undefined;
    };

    // Gara tra rete e timeout: se la rete è lenta si usa la cache,
    // ma la risposta di rete continua ad aggiornare la cache in background.
    const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS));
    try {
        const winner = await Promise.race([networkPromise, timeout]);
        if (winner) return winner;
        const cached = await fromCache();
        return cached || await networkPromise;
    } catch (err) {
        const cached = await fromCache();
        if (cached) return cached;
        return new Response('Offline e risorsa non disponibile in cache', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
    }
}

// Risorse esterne: risposta immediata dalla cache, aggiornamento in background
async function staleWhileRevalidate(event) {
    const request = event.request;

    let cacheUpdate = Promise.resolve();
    const networkPromise = fetch(request).then(response => {
        if (isCacheable(response)) {
            cacheUpdate = putInCache(request, response.clone());
        }
        return response;
    }).catch(() => undefined);
    event.waitUntil(networkPromise.then(() => cacheUpdate));

    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await networkPromise;
    return response || Response.error();
}

// FASE DI FETCH
self.addEventListener('fetch', event => {
    const request = event.request;

    // Solo GET http/https (Firestore usa POST, estensioni usano altri protocolli)
    if (request.method !== 'GET') return;
    if (!request.url.startsWith('http')) return;

    const url = new URL(request.url);
    if (BYPASS_HOSTS.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) return;
    if (url.pathname.startsWith('/__/auth/')) return; // handler login Firebase
    if (url.pathname.startsWith('/push/')) return; // servizio notifiche

    if (url.origin === self.location.origin) {
        event.respondWith(networkFirst(event));
    } else {
        event.respondWith(staleWhileRevalidate(event));
    }
});

// ==========================================
// NOTIFICHE PUSH
// ==========================================
// Il segnale che arriva dal servizio (worker/) è vuoto: il testo si compone qui,
// leggendo il piano che js/push.js ha salvato sul telefono.
const LATE_MS = 4 * 3600 * 1000; // un avviso più vecchio di così non si mostra più

// Legge (e se richiesto cancella) un valore dal database usato da idb-keyval nell'app
function readStored(key, remove = false) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        // Stesso archivio creato da idb-keyval: altrimenti l'app lo troverebbe incompleto
        open.onupgradeneeded = () => open.result.createObjectStore('keyval');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const tx = open.result.transaction('keyval', remove ? 'readwrite' : 'readonly');
            const store = tx.objectStore('keyval');
            const get = store.get(key);
            if (remove) store.delete(key);
            tx.oncomplete = () => { open.result.close(); resolve(get.result); };
            tx.onabort = () => { open.result.close(); reject(tx.error); };
        };
    });
}

// Pulsante "Preso": toglie i farmaci dal piano (niente altri avvisi) e li annota in PushTaken.
// I dati dell'app non si toccano da qui: un'app rimasta aperta li sovrascriverebbe.
// Sarà js/push.js (applyPushTaken) a registrarli.
function recordTaken(items) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onupgradeneeded = () => open.result.createObjectStore('keyval');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const tx = open.result.transaction('keyval', 'readwrite');
            const store = tx.objectStore('keyval');
            const plan = store.get('PushPlan');
            const queue = store.get('PushTaken');
            queue.onsuccess = () => {
                store.put([...(queue.result || []), ...items], 'PushTaken');
                if (plan.result) {
                    const entries = plan.result.entries.filter(e =>
                        !items.some(i => i.medId === e.medId && i.profileId === e.profileId && i.day === localDay(e.at)));
                    store.put({ ...plan.result, entries }, 'PushPlan');
                }
            };
            tx.oncomplete = () => { open.result.close(); resolve(); };
            tx.onabort = () => { open.result.close(); reject(tx.error); };
        };
    });
}

// Giorno locale YYYY-MM-DD, come getLocalDateString nell'app
function localDay(ms) {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function describePush(plan, testAt, now) {
    if (testAt && now - testAt < 2 * 60 * 1000) {
        return { title: 'Notifica di prova', body: 'Le notifiche di MedicinePro funzionano.', tag: 'medicinepro-test' };
    }
    const due = ((plan && plan.entries) || []).filter(e => e.at <= now + 60 * 1000 && e.at >= now - LATE_MS);
    if (due.length > 0) {
        let body;
        if (plan.showNames) {
            const several = new Set(plan.entries.map(e => e.profile)).size > 1;
            body = due.map(e => (several ? e.profile + ': ' : '') + e.med + (e.dose ? ' (' + e.dose + ')' : '')).join('\n');
        } else {
            body = due.length === 1 ? 'Hai 1 farmaco da prendere.' : `Hai ${due.length} farmaci da prendere.`;
        }
        const items = due.map(e => ({ profileId: e.profileId, medId: e.medId, day: localDay(e.at) }));
        // Un piano salvato da una versione precedente non ha gli identificativi: niente pulsante
        const actions = items.every(i => i.medId) ? [{ action: 'preso', title: due.length === 1 ? 'Preso' : 'Tutti presi' }] : [];
        return { title: 'È ora dei farmaci', body, tag: 'medicinepro-due', items, actions };
    }
    if (plan && plan.renewAt && now >= plan.renewAt - 60 * 1000) {
        return { title: 'Apri MedicinePro', body: "Non apri l'app da un mese: aprila per continuare a ricevere i promemoria.", tag: 'medicinepro-due' };
    }
    // Una notifica va mostrata comunque: se il segnale resta "muto" il telefono revoca il permesso
    return { title: 'MedicinePro', body: 'Nessun farmaco da segnare adesso.', tag: 'medicinepro-due' };
}

self.addEventListener('push', event => {
    event.waitUntil((async () => {
        let message;
        try {
            const testAt = await readStored('PushTest', true);
            message = describePush(await readStored('PushPlan'), testAt, Date.now());
        } catch (err) {
            // Dati illeggibili: meglio un avviso generico che nessun avviso
            message = { title: 'È ora dei farmaci', body: "Apri l'app per vedere cosa prendere.", tag: 'medicinepro-due' };
        }
        await self.registration.showNotification(message.title, {
            body: message.body,
            tag: message.tag,
            renotify: true,
            icon: './icons/icon-192.png',
            badge: './icons/badge-96.png', // simbolo nella barra di stato Android (sagoma bianca)
            lang: 'it',
            // La prova apre solo l'app, gli altri avvisi portano ai farmaci da prendere
            data: { due: message.tag === 'medicinepro-due', items: message.items },
            actions: message.actions || [] // iPhone non mostra pulsanti nelle notifiche web
        });
    })());
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const data = event.notification.data || {};
        const due = !!data.due;
        // Solo le finestre di MedicinePro: sullo stesso dominio possono esserci altre app
        const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
            .filter(w => w.url.startsWith(self.registration.scope));

        if (event.action === 'preso') {
            try {
                await recordTaken(data.items);
                windows.forEach(w => w.postMessage({ type: 'preso' }));
            } catch (err) {
                // Mai lasciar credere che sia stato registrato
                await self.registration.showNotification('Non registrato', {
                    body: "Non è stato possibile segnare i farmaci come presi: tocca qui e segnali nell'app.",
                    tag: 'medicinepro-due',
                    icon: './icons/icon-192.png',
                    badge: './icons/badge-96.png',
                    lang: 'it',
                    data: { due: true }
                });
            }
            return;
        }

        const open = windows[0];
        if (open) {
            if (due) open.postMessage({ type: 'da-prendere' });
            return open.focus();
        }
        return self.clients.openWindow(due ? './index.html#da-prendere' : './index.html');
    })());
});
