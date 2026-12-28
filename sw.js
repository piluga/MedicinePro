// Con la strategia network-first per i file locali NON serve più cambiare
// questo nome a ogni modifica di js/*.js, index.html o style.css: basta pubblicare.
// Incrementalo solo se cambi l'elenco delle risorse precaricate qui sotto
// (per esempio se aggiungi o rinomini un file in js/).
const CACHE_NAME = 'medicinepro-cache-v43';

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
    './js/symptoms.js',
    './js/health.js',
    './js/reminders.js',
    './js/push.js',
    './js/navigation.js',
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
                // Solo le proprie: su piluga.github.io ci sono anche altre app con le loro cache
                .filter(name => name.startsWith('medicinepro-cache-') && name !== CACHE_NAME)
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
// Ogni notifica riguarda UNA persona e UN orario: i suoi pulsanti agiscono solo su quei farmaci.
const LATE_MS = 4 * 3600 * 1000;   // un avviso più vecchio di così non si mostra più
const SNOOZE_MS = 15 * 60 * 1000;  // durata di "Rimanda"

// Apre il database usato da idb-keyval nell'app ed esegue work(store) in un'unica transazione
function withStore(work) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        // Stesso archivio creato da idb-keyval: altrimenti l'app lo troverebbe incompleto
        open.onupgradeneeded = () => open.result.createObjectStore('keyval');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const tx = open.result.transaction('keyval', 'readwrite');
            let result;
            tx.oncomplete = () => { open.result.close(); resolve(result); };
            tx.onabort = () => { open.result.close(); reject(tx.error); };
            work(tx.objectStore('keyval'), value => { result = value; });
        };
    });
}

// Dati per la notifica; la richiesta di prova vale una volta sola
function readPushData() {
    return withStore((store, done) => {
        const plan = store.get('PushPlan'), shown = store.get('PushShown'), test = store.get('PushTest');
        test.onsuccess = () => {
            store.delete('PushTest');
            done({ plan: plan.result, shown: shown.result || [], testAt: test.result });
        };
    });
}

// Ricorda gli avvisi già mostrati, così quello successivo non li ripete
function rememberShown(keys, now) {
    return withStore(store => {
        const get = store.get('PushShown');
        get.onsuccess = () => {
            const recent = (get.result || []).filter(s => s.when > now - 2 * LATE_MS);
            store.put([...recent, ...keys.map(key => ({ key, when: now }))], 'PushShown');
        };
    });
}

const sameDose = (item, e) => item.medId === e.medId && item.profileId === e.profileId && item.day === localDay(e.at);

// Pulsante "Preso": toglie i farmaci dal piano (niente altri avvisi) e li annota in PushTaken.
// I dati dell'app non si toccano da qui: un'app rimasta aperta li sovrascriverebbe.
// Sarà js/push.js (applyPushTaken) a registrarli.
function recordTaken(items) {
    return withStore(store => {
        const plan = store.get('PushPlan'), queue = store.get('PushTaken');
        queue.onsuccess = () => {
            const taken = items.map(({ profileId, medId, day }) => ({ profileId, medId, day }));
            store.put([...(queue.result || []), ...taken], 'PushTaken');
            if (plan.result) {
                const entries = plan.result.entries.filter(e => !items.some(i => sameDose(i, e)));
                store.put({ ...plan.result, entries }, 'PushPlan');
            }
        };
    });
}

// Pulsante "Rimanda": sposta l'avviso nel piano e lo annota in PushSnoozed,
// che js/push.js usa quando ricalcola il piano
function recordSnooze(items, until) {
    return withStore(store => {
        const plan = store.get('PushPlan'), list = store.get('PushSnoozed');
        list.onsuccess = () => {
            const others = (list.result || []).filter(s => !items.some(i => sameDose(i, s)));
            const moved = [];
            const entries = ((plan.result && plan.result.entries) || []).map(e => {
                if (!items.some(i => sameDose(i, e))) return e;
                const entry = { ...e, until };
                moved.push(entry);
                return entry;
            });
            store.put([...others, ...moved], 'PushSnoozed');
            if (plan.result) store.put({ ...plan.result, entries }, 'PushPlan');
        };
    });
}

// Chiede al servizio un nuovo segnale all'orario indicato
async function requestSnooze(server, at) {
    const sub = await self.registration.pushManager.getSubscription();
    if (!server || !sub) throw new Error('Notifiche non attive');
    const res = await fetch(server.replace(/\/+$/, '') + '/push/snooze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint, at })
    });
    if (!res.ok) throw new Error('Il servizio ha risposto ' + res.status);
}

// Giorno locale YYYY-MM-DD, come getLocalDateString nell'app
function localDay(ms) {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Restituisce l'elenco delle notifiche da mostrare (sempre almeno una:
// se il segnale resta "muto" il telefono revoca il permesso)
function describePush(plan, testAt, now, shown = []) {
    if (testAt && now - testAt < 2 * 60 * 1000) {
        return [{ title: 'Notifica di prova', body: 'Le notifiche di MedicinePro funzionano.', tag: 'medicinepro-test' }];
    }
    const entries = (plan && plan.entries) || [];
    const when = e => e.until || e.at;
    const keyOf = e => [e.profileId, e.medId, when(e)].join('|');
    const already = new Set(shown.map(s => s.key));

    // Un gruppo per ogni persona e orario, solo con i farmaci non ancora notificati
    const groups = new Map();
    entries.filter(e => when(e) <= now + 60 * 1000 && when(e) >= now - LATE_MS && !already.has(keyOf(e))).forEach(e => {
        const id = [e.profileId || e.profile, e.at, when(e)].join('-');
        groups.set(id, [...(groups.get(id) || []), e]);
    });

    if (groups.size > 0) {
        const severalPeople = new Set(entries.map(e => e.profileId || e.profile)).size > 1;
        return [...groups].map(([id, due]) => {
            const time = new Date(due[0].at);
            const clock = String(time.getHours()).padStart(2, '0') + ':' + String(time.getMinutes()).padStart(2, '0');
            const actions = [];
            // Un piano salvato da una versione precedente non ha questi dati: niente pulsanti
            if (due.every(e => e.medId)) {
                actions.push({ action: 'preso', title: due.length === 1 ? 'Preso' : 'Tutti presi' });
                if (plan.server) actions.push({ action: 'rimanda', title: 'Rimanda 15 min' });
            }
            return {
                title: 'Farmaci delle ore ' + clock + (severalPeople && plan.showNames ? ' · ' + due[0].profile : ''),
                body: plan.showNames
                    ? due.map(e => e.med + (e.dose ? ' (' + e.dose + ')' : '')).join('\n')
                    : (due.length === 1 ? 'Hai 1 farmaco da prendere.' : `Hai ${due.length} farmaci da prendere.`),
                tag: 'medicinepro-due-' + id,
                keys: due.map(keyOf),
                items: due.map(e => ({ profileId: e.profileId, medId: e.medId, day: localDay(e.at) })),
                actions,
                server: plan.server
            };
        });
    }
    if (plan && plan.renewAt && now >= plan.renewAt - 60 * 1000) {
        return [{ title: 'Apri MedicinePro', body: "Non apri l'app da un mese: aprila per continuare a ricevere i promemoria.", tag: 'medicinepro-info' }];
    }
    return [{ title: 'MedicinePro', body: 'Nessun nuovo farmaco da segnare.', tag: 'medicinepro-info' }];
}

function showMessage(message) {
    return self.registration.showNotification(message.title, {
        body: message.body,
        tag: message.tag,
        renotify: true,
        icon: './icons/icon-192.png',
        badge: './icons/badge-96.png', // simbolo nella barra di stato Android (sagoma bianca)
        lang: 'it',
        data: { items: message.items, message },
        actions: message.actions || [] // iPhone non mostra pulsanti nelle notifiche web
    });
}

self.addEventListener('push', event => {
    event.waitUntil((async () => {
        const now = Date.now();
        let messages;
        try {
            const { plan, shown, testAt } = await readPushData();
            messages = describePush(plan, testAt, now, shown);
        } catch (err) {
            // Dati illeggibili: meglio un avviso generico che nessun avviso
            messages = [{ title: 'È ora dei farmaci', body: "Apri l'app per vedere cosa prendere.", tag: 'medicinepro-info' }];
        }
        await Promise.all(messages.map(showMessage));
        const keys = messages.flatMap(m => m.keys || []);
        if (keys.length > 0) await rememberShown(keys, now);
    })());
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const { items, message } = event.notification.data || {};
        // Solo le finestre di MedicinePro: sullo stesso dominio possono esserci altre app
        const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
            .filter(w => w.url.startsWith(self.registration.scope));

        if (event.action === 'preso') {
            try {
                await recordTaken(items);
                windows.forEach(w => w.postMessage({ type: 'preso' }));
            } catch (err) {
                // Mai lasciar credere che sia stato registrato: la notifica torna con i suoi pulsanti
                await showMessage({ ...message, title: 'Non registrato', body: "Non è stato possibile segnare come preso. Riprova o segnalo nell'app." });
            }
            return;
        }

        if (event.action === 'rimanda') {
            try {
                const until = Date.now() + SNOOZE_MS;
                await requestSnooze(message.server, until);
                await recordSnooze(items, until);
                windows.forEach(w => w.postMessage({ type: 'rimandato' }));
            } catch (err) {
                await showMessage({ ...message, title: 'Non rimandato', body: 'Serve la connessione internet. I farmaci sono ancora da prendere.' });
            }
            return;
        }

        const open = windows[0];
        if (open) {
            if (items) open.postMessage({ type: 'da-prendere', items });
            return open.focus();
        }
        // Dopo # l'indirizzo resta sul telefono: contiene solo identificativi interni
        return self.clients.openWindow('./index.html' + (items ? '#da-prendere=' + encodeURIComponent(JSON.stringify(items)) : ''));
    })());
});
