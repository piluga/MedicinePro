// MedicinePro - push.js
// Notifiche sul telefono, anche ad app chiusa (servizio in worker/, indirizzo in config.js)
//
// - Al servizio si mandano SOLO gli orari dei prossimi avvisi, mai nomi di persone o farmaci.
// - Il "piano" con i nomi resta sul telefono (IndexedDB, chiave PushPlan): all'arrivo del
//   segnale è sw.js a leggerlo e a comporre la notifica.

Object.assign(app, {
    PUSH_DAYS: 30,        // giorni programmati in anticipo (si rinnovano a ogni apertura dell'app)
    PUSH_STATE_KEY: 'MedicineProPush',
    pushSyncTimer: null,

    // Impostazioni di QUESTO telefono: non fanno parte del backup
    getPushState() {
        try { return JSON.parse(localStorage.getItem(this.PUSH_STATE_KEY)) || {}; } catch (e) { return {}; }
    },
    setPushState(changes) {
        try { localStorage.setItem(this.PUSH_STATE_KEY, JSON.stringify({ ...this.getPushState(), ...changes })); } catch (e) { /* memoria non disponibile */ }
    },

    // Motivo per cui le notifiche non si possono usare qui (null = si possono usare)
    pushUnsupportedReason() {
        if (window.navigator.standalone === false) {
            return "Su iPhone e iPad le notifiche funzionano solo con l'app installata: apri il sito in Safari, tocca Condividi, poi \"Aggiungi alla schermata Home\" e apri MedicinePro da lì (serve iOS 16.4 o successivo).";
        }
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || typeof idbKeyval === 'undefined') {
            return "Questo browser non supporta le notifiche.";
        }
        return null;
    },

    // Un farmaco avvisa se ha un orario impostato; la scelta fatta nella sua scheda (med.notify) prevale
    wantsNotification(med, iso) {
        if (typeof med.notify === 'boolean') return med.notify;
        return !!(med.specificTime || (iso && med.daySpecificTimes && med.daySpecificTimes[iso]));
    },

    // --- Casella "Notifica" nella scheda del farmaco ---
    // choice: true/false = scelta esplicita, undefined = segue l'orario
    setNotifyField(choice) {
        this.notifyChoice = choice;
        this.updateNotifyField();
    },
    updateNotifyField() {
        const time = document.getElementById('input-med-specific-time').value;
        const checked = typeof this.notifyChoice === 'boolean' ? this.notifyChoice : !!time;
        document.getElementById('input-med-notify').checked = checked;

        let hint = 'Nessun avviso per questo farmaco.';
        if (checked && time) hint = `Avviso alle ${time}.`;
        else if (checked) {
            const times = Object.keys(this.STANDARD_TIMES).filter(t => this.selectedTimes.includes(t)).map(t => this.STANDARD_TIMES[t]);
            hint = times.length ? `Senza orario, avviso alle ${times.join(', ')}.` : 'Scegli un orario o una fascia della giornata.';
        }
        if (checked && PUSH_SERVER_URL && !this.getPushState().enabled) hint += ' Prima attiva le notifiche in Impostazioni.';
        document.getElementById('med-notify-hint').textContent = hint;
    },

    // Promemoria dei prossimi giorni: un elemento per ogni dose prevista, da notificare e non ancora presa
    buildPushPlan(now = new Date()) {
        const entries = [];
        const todayISO = this.getLocalDateString(now);
        for (let i = 0; i < this.PUSH_DAYS; i++) {
            const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
            const iso = this.getLocalDateString(day);
            this.data.profiles.forEach(profile => profile.meds.forEach(med => {
                if (!this.isScheduledOn(med, iso) || !this.wantsNotification(med, iso)) return;
                if (iso === todayISO && med.taken && this.data.lastOpened === todayISO) return;
                const time = (med.daySpecificTimes && med.daySpecificTimes[iso]) || med.specificTime || this.STANDARD_TIMES[med.time] || '08:00';
                const [h, m] = time.split(':').map(Number);
                const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
                if (!Number.isFinite(at)) return;
                entries.push({ at, profileId: profile.id, medId: med.id, profile: profile.nickname || profile.name, med: med.name, dose: this.getDoseOn(med, iso) || '' });
            }));
        }
        entries.sort((a, b) => a.at - b.at);
        // Ultimo avviso: se l'app non viene aperta per un mese, ricorda di riaprirla
        const renewAt = entries.length
            ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + this.PUSH_DAYS, 9, 0).getTime() : null;
        // server: serve a sw.js per il pulsante "Rimanda"
        return { entries, renewAt, showNames: !!this.getPushState().showNames, server: PUSH_SERVER_URL };
    },

    pushTimes(plan, now = Date.now()) {
        // 3 minuti di margine: un avviso di questo istante non va perso se si salva proprio ora
        const times = plan.entries.map(e => e.until || e.at);
        if (plan.renewAt) times.push(plan.renewAt);
        return [...new Set(times)].filter(t => t > now - 3 * 60 * 1000);
    },

    // keepalive: la richiesta si completa anche se l'app viene chiusa subito dopo
    async pushRequest(path, body) {
        const res = await fetch(PUSH_SERVER_URL.replace(/\/+$/, '') + path, body
            ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }
            : {});
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `errore ${res.status}`);
        return data;
    },

    async getPushSubscription(create = false) {
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (sub || !create) return sub;
        const { key } = await this.pushRequest('/push/key');
        const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
        return reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0))
        });
    },

    async enablePush() {
        const reason = this.pushUnsupportedReason();
        if (reason) { this.showAlert("Notifiche non disponibili", reason); return; }

        // Il permesso va chiesto subito dopo il tocco, prima di qualsiasi attesa
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            this.showAlert("Permesso negato", "Per ricevere i promemoria consenti le notifiche di MedicinePro nelle impostazioni del telefono, poi riprova.");
            this.renderPushSettings();
            return;
        }

        this.toggleLoading(true, "Attivazione notifiche...");
        try {
            // Un'iscrizione vecchia potrebbe appartenere a un altro servizio: si riparte da zero
            const old = await this.getPushSubscription();
            if (old) await old.unsubscribe();
            await this.getPushSubscription(true);
            this.setPushState({ enabled: true, synced: null });
            await this.syncPush();
            this.showAlert("Notifiche attive", "Riceverai un avviso per i farmaci con un orario impostato. Puoi cambiare la scelta nella scheda di ogni farmaco. Usa \"Invia una prova\" per verificare che arrivi.");
        } catch (err) {
            console.error('Attivazione notifiche:', err);
            const sub = await this.getPushSubscription().catch(() => null);
            if (sub) await sub.unsubscribe().catch(() => {});
            this.setPushState({ enabled: false });
            this.showAlert("Errore", "Non è stato possibile attivare le notifiche. Verifica la connessione internet e riprova.\n\nMotivo: " + err.message);
        } finally {
            this.toggleLoading(false);
            this.renderPushSettings();
        }
    },

    async disablePush() {
        this.setPushState({ enabled: false, synced: null });
        clearTimeout(this.pushSyncTimer);
        try {
            const sub = await this.getPushSubscription();
            if (sub) {
                // Annullare l'iscrizione basta a fermare gli avvisi, anche se il servizio non risponde
                await sub.unsubscribe();
                await this.pushRequest('/push/remove', { endpoint: sub.endpoint }).catch(() => {});
            }
            await idbKeyval.del('PushPlan');
        } catch (err) { console.error('Disattivazione notifiche:', err); }
        this.renderPushSettings();
        this.showAlert("Notifiche disattivate", "Questo telefono non riceverà più promemoria.");
    },

    // Salva il piano sul telefono e manda gli orari al servizio (solo se sono cambiati)
    async syncPush() {
        if (!PUSH_SERVER_URL || !this.getPushState().enabled) return;
        const plan = this.buildPushPlan();
        const snoozed = await this.mergeSnoozed(plan);
        await idbKeyval.set('PushPlan', plan);
        await this.closeDoneNotifications(plan);

        // Se il telefono ha annullato l'iscrizione, la si ricrea
        const sub = await this.getPushSubscription(true);
        const times = this.pushTimes(plan);
        const signature = sub.endpoint + '|' + times.join();
        // Con avvisi rimandati si invia sempre: "Rimanda" ha cambiato gli orari sul servizio
        if (!snoozed && signature === this.getPushState().synced) return;
        await this.pushRequest('/push/sync', { endpoint: sub.endpoint, times });
        this.setPushState({ synced: signature, failed: false });
    },

    // Farmaci tutti segnati: toglie l'avviso rimasto nella tendina
    async closeDoneNotifications(plan) {
        const today = this.getLocalDateString();
        const reg = await navigator.serviceWorker.ready;
        (await reg.getNotifications()).forEach(n => {
            const items = n.data && n.data.items;
            // Dopo mezzanotte l'avviso di ieri sera resta: si può ancora toccare "Preso"
            if (!items || items.some(i => i.day !== today)) return;
            const pending = items.some(i => plan.entries.some(e => e.profileId === i.profileId && e.medId === i.medId &&
                this.getLocalDateString(new Date(e.at)) === i.day));
            if (!pending) n.close();
        });
    },

    // Riporta nel piano appena calcolato gli avvisi spostati con "Rimanda" (PushSnoozed, scritto da sw.js)
    // ed elimina quelli superati. Restituisce true se ce n'erano.
    async mergeSnoozed(plan) {
        const list = await idbKeyval.get('PushSnoozed');
        if (!list || list.length === 0) return false;
        const today = this.getLocalDateString();
        const expired = new Set();
        list.forEach(s => {
            const same = e => e.profileId === s.profileId && e.medId === s.medId && e.at === s.at;
            const entry = plan.entries.find(same);
            const day = this.getLocalDateString(new Date(s.at));
            if (s.until > Date.now() - 4 * 3600 * 1000) {
                if (entry) { entry.until = s.until; return; }
                // Rimandato a cavallo della mezzanotte: il piano di oggi non comprende più ieri
                const profile = this.data.profiles.find(p => p.id === s.profileId);
                const med = profile && profile.meds.find(m => m.id === s.medId);
                if (day < today && med && !(med.history && med.history[day])) { plan.entries.push(s); return; }
            }
            expired.add(JSON.stringify(s)); // preso, sospeso, eliminato, orario cambiato o troppo vecchio
        });
        if (expired.size > 0) {
            await idbKeyval.update('PushSnoozed', l => (l || []).filter(s => !expired.has(JSON.stringify(s))));
        }
        return true;
    },

    // Chiamata a ogni salvataggio e apertura. Una sola sincronizzazione alla volta:
    // altrimenti una richiesta vecchia potrebbe arrivare dopo quella nuova
    requestPushSync(delay = 800) {
        if (!PUSH_SERVER_URL || !this.getPushState().enabled) return;
        clearTimeout(this.pushSyncTimer);
        this.pushSyncTimer = setTimeout(() => {
            this.pushSyncTimer = null;
            this.pushQueue = (this.pushQueue || Promise.resolve())
                .then(() => this.syncPush())
                .catch(err => {
                    // Offline o servizio irraggiungibile: si riprova alla prossima apertura o connessione
                    console.warn('Sincronizzazione notifiche non riuscita:', err);
                    this.setPushState({ failed: true });
                })
                .then(() => this.renderPushSettings());
        }, delay);
    },

    async testPush() {
        this.toggleLoading(true, "Invio della prova...");
        try {
            await this.syncPush();
            const sub = await this.getPushSubscription();
            await idbKeyval.set('PushTest', Date.now());
            await this.pushRequest('/push/test', { endpoint: sub.endpoint });
            this.showAlert("Prova inviata", "La notifica dovrebbe arrivare entro pochi secondi.");
        } catch (err) {
            console.error('Prova notifiche:', err);
            this.setPushState({ synced: null });
            this.showAlert("Errore", "Prova non riuscita. Verifica la connessione internet e riprova.\n\nMotivo: " + err.message);
        } finally {
            this.toggleLoading(false);
        }
    },

    setPushNames(checked) {
        this.setPushState({ showNames: checked });
        this.requestPushSync(0);
    },

    renderPushSettings() {
        const box = document.getElementById('push-settings');
        box.classList.toggle('hidden', !PUSH_SERVER_URL);
        if (!PUSH_SERVER_URL) return;
        const state = this.getPushState();
        const allowed = 'Notification' in window && Notification.permission === 'granted';
        const active = !!state.enabled && allowed;

        let status = 'Non attive su questo telefono.';
        if (state.enabled && !allowed) status = 'Bloccate: consenti le notifiche di MedicinePro nelle impostazioni del telefono.';
        else if (active && state.failed) status = 'Attive, ma le ultime modifiche non sono ancora state inviate: serve la connessione internet.';
        else if (active) status = 'Attive su questo telefono.';
        document.getElementById('push-status').textContent = status;

        document.getElementById('btn-push-enable').classList.toggle('hidden', active);
        document.getElementById('push-active-controls').classList.toggle('hidden', !active);
        document.getElementById('pref-push-names').checked = !!state.showNames;
    },

    // --- TOCCO SULLA NOTIFICA: porta ai farmaci da prendere ---
    dueHighlight: { day: '', ids: [] },

    // Farmaco da evidenziare: era nella notifica e non è ancora stato segnato
    isDueHighlighted(med) {
        const today = this.getLocalDateString();
        return this.dueHighlight.day === today && this.dueHighlight.ids.includes(med.id) &&
            !med.taken && this.isScheduledOn(med, today);
    },

    // items: i farmaci della notifica toccata, [{ profileId, medId, day }]
    openDueMeds(items) {
        // Finestra aperta (es. modifica di un farmaco): cambiare profilo sotto farebbe perdere il lavoro
        const passive = ['modal-new-day', 'modal-app-updated', 'modal-alert'];
        if ([...document.querySelectorAll('[id^="modal-"]:not(.hidden)')].some(m => !passive.includes(m.id))) return;
        if (!Array.isArray(items) || items.length === 0) return;

        const profile = this.data.profiles.find(p => p.id === items[0].profileId);
        if (!profile) return;
        const today = this.getLocalDateString();
        this.dueHighlight = { day: today, ids: items.filter(i => i.day === today).map(i => i.medId) };
        this.goHome();
        this.openProfile(profile.id);
    },

    // All'apertura del profilo: apre le fasce dei farmaci evidenziati e scorre fino all'ultimo in ordine di orario
    revealDueMeds(profile) {
        const ids = this.dueHighlight.ids.filter(id => profile.meds.some(m => m.id === id && this.isDueHighlighted(m)));
        if (ids.length === 0) return;
        const slots = profile.meds.filter(m => ids.includes(m.id)).map(m => m.time);
        this.expandedSections = [...new Set([...this.expandedSections, ...slots])];
        this.renderMedications();
        const target = ids[ids.length - 1];
        const card = [...document.querySelectorAll('[data-med-id]')].find(c => c.dataset.medId === target);
        if (card) card.scrollIntoView({ block: 'center' });
    },

    // --- PULSANTE "PRESO" DELLA NOTIFICA ---
    // Registra i farmaci annotati da sw.js in PushTaken: [{ profileId, medId, day }].
    // Ripetere la stessa annotazione non ha effetti (né doppie assunzioni né doppie scorte).
    async applyPushTaken() {
        if (typeof idbKeyval === 'undefined') return;
        try {
            const items = await idbKeyval.get('PushTaken');
            if (!items || items.length === 0) return;

            // Prima si chiude il giorno precedente, altrimenti le spunte di oggi verrebbero azzerate
            this.checkDailyReset();
            this.checkNewDay();
            const today = this.getLocalDateString();
            items.forEach(({ profileId, medId, day }) => {
                const profile = this.data.profiles.find(p => p.id === profileId);
                const med = profile && profile.meds.find(m => m.id === medId);
                if (!med) return; // eliminato nel frattempo
                if (!med.history) med.history = {};
                if (day === today) {
                    med.taken = true;
                } else if (!med.history[day]) {
                    // Giorno già chiuso: la scorta si scala ora, su tutte le fasce dello stesso farmaco
                    const copies = profile.meds.filter(m => (m.sharedId || m.id) === (med.sharedId || med.id));
                    const current = Math.min(...copies.map(m => parseFloat(m.boxQty) || 0));
                    const qty = Math.max(0, Math.round((current - this.parseDose(this.getDoseOn(med, day))) * 100) / 100);
                    copies.forEach(m => { m.boxQty = qty; });
                }
                med.history[day] = true;
            });

            if (!await this.saveData()) return; // resta in lista: si riprova alla prossima apertura
            const done = new Set(items.map(i => JSON.stringify(i)));
            await idbKeyval.update('PushTaken', list => (list || []).filter(i => !done.has(JSON.stringify(i))));
            if (this.currentProfileId) this.renderMedications();
            else this.renderProfiles();
        } catch (err) {
            console.error('Registrazione dei farmaci presi dalla notifica:', err);
        }
    },

    // App aperta da chiusa toccando la notifica (indirizzo usato da sw.js)
    checkDueLink() {
        if (!location.hash.startsWith('#da-prendere')) return;
        let items = null;
        try { items = JSON.parse(decodeURIComponent(location.hash.split('=')[1])); } catch (e) { /* link senza farmaci */ }
        history.replaceState(null, '', location.pathname + location.search);
        this.openDueMeds(items);
    },

    initPush() {
        this.checkDueLink();
        window.addEventListener('hashchange', () => this.checkDueLink());
        if ('serviceWorker' in navigator) {
            // App già aperta: il tocco arriva come messaggio da sw.js
            navigator.serviceWorker.addEventListener('message', e => {
                if (!e.data) return;
                if (e.data.type === 'da-prendere') this.openDueMeds(e.data.items);
                if (e.data.type === 'preso') this.applyPushTaken();
                if (e.data.type === 'rimandato') this.requestPushSync(0);
            });
        }
        this.renderPushSettings();
        this.requestPushSync();
        window.addEventListener('online', () => this.requestPushSync());
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.requestPushSync();
            // App che si chiude con modifiche in attesa: si inviano subito
            else if (this.pushSyncTimer) this.requestPushSync(0);
        });
    }
});
