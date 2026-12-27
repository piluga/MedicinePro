// MedicinePro - navigation.js
// Passaggio tra le schermate, tasto/gesto "indietro" del telefono, scorrimenti con il dito
//
// Il telefono sa tornare indietro solo tra le voci della cronologia del browser: senza voci
// il gesto "indietro" chiude l'app. Qui ogni livello aperto (schermata diversa dalla home,
// finestra, fotocamera) ha la sua voce, e "indietro" chiude un livello alla volta.
// Non serve chiamare nulla quando si apre o si chiude una finestra: i cambiamenti
// si rilevano osservando gli elementi della pagina.

Object.assign(app, {
    VIEWS: ['view-profiles', 'view-medications', 'view-settings', 'view-management', 'view-contacts'],
    // Livelli in cui si scrive qualcosa: prima di abbandonarli si chiede conferma
    FORM_LAYERS: ['view-settings', 'modal-med', 'modal-day-detail', 'modal-contact', 'modal-add-profile',
        'modal-edit-profile', 'modal-doctor', 'modal-add-health'],

    layers: [],          // id dei livelli aperti, dal più vecchio al più recente
    layerSnapshots: {},  // contenuto dei moduli al momento dell'apertura
    navDepth: 0,         // voci della cronologia aggiunte dall'app
    navPending: false,   // spostamento nella cronologia chiesto dall'app e non ancora avvenuto

    // Mostra una schermata, dall'inizio, e nasconde le altre
    showView(id) {
        this.VIEWS.forEach(v => document.getElementById(v).classList.toggle('hidden', v !== id));
        document.getElementById('btn-back').classList.toggle('hidden', id === 'view-profiles');
        // A scorrere è questo contenitore, non la finestra
        document.getElementById('app-container').scrollTop = 0;
    },
    currentView() {
        return this.VIEWS.find(v => !document.getElementById(v).classList.contains('hidden')) || 'view-profiles';
    },

    // Freccia in alto e trascinamento dal bordo: dalla schermata aperta alla home
    goBack() {
        this.closeLayer(this.currentView());
    },

    initNavigation() {
        const observer = new MutationObserver(() => this.syncNavigation());
        [...this.getDialogs(), ...this.VIEWS.map(v => document.getElementById(v))]
            .forEach(el => observer.observe(el, { attributes: true, attributeFilter: ['class', 'style'] }));
        window.addEventListener('popstate', e => this.onHistoryBack(e.state));

        // Dopo un ricaricamento le voci di prima sono ancora lì: syncNavigation le toglie
        this.navDepth = (history.state && history.state.mp) || 0;
        this.syncNavigation();
        this.initSwipe();
    },

    getDialogs() {
        return [...document.querySelectorAll('.modal-overlay, #modal-pharmacy-view, #camera-container')];
    },
    isBusy() {
        return document.getElementById('loading-overlay').style.display === 'flex';
    },

    // Aggiorna l'elenco dei livelli aperti
    refreshLayers() {
        const view = this.currentView();
        const dialogs = this.getDialogs()
            .filter(el => el.id === 'camera-container' ? el.style.display === 'flex' : !el.classList.contains('hidden'))
            .map(el => el.id);
        const open = view === 'view-profiles' ? dialogs : [view, ...dialogs];
        const before = this.layers;
        const kept = before.filter(id => dialogs.includes(id));
        this.layers = [...open.filter(id => id === view), ...kept, ...dialogs.filter(id => !kept.includes(id))];

        this.layers.filter(id => !before.includes(id) && this.FORM_LAYERS.includes(id))
            .forEach(id => { this.layerSnapshots[id] = this.readFormState(id); });
    },

    // Porta la cronologia ad avere una voce per ogni livello aperto
    syncNavigation() {
        this.refreshLayers();
        if (this.navPending) return; // si riprende quando lo spostamento in corso è finito
        const target = this.layers.length;
        while (this.navDepth < target) {
            this.navDepth++;
            history.pushState({ mp: this.navDepth }, '');
        }
        if (this.navDepth > target) {
            // Livelli chiusi con un pulsante: si tolgono le voci rimaste
            this.navPending = true;
            this.navTimer = setTimeout(() => this.finishNavigation(), 1000); // se il browser non risponde
            history.go(target - this.navDepth);
        }
    },
    finishNavigation() {
        clearTimeout(this.navTimer);
        this.navPending = false;
        this.navDepth = (history.state && history.state.mp) || 0;
        this.syncNavigation();
    },

    // Chiamata dal browser: gesto/tasto "indietro", oppure fine di uno spostamento chiesto da syncNavigation
    onHistoryBack(state) {
        if (this.navPending) { this.finishNavigation(); return; }
        this.navDepth = (state && state.mp) || 0;
        this.refreshLayers();
        // Durante un'attesa (salvataggio, analisi) non si chiude nulla
        while (!this.isBusy() && this.layers.length > this.navDepth) {
            if (!this.closeLayer(this.topLayer())) break;
            this.refreshLayers();
        }
        this.syncNavigation();
    },

    // Il livello che si vede sopra gli altri: conta prima lo z-index, poi l'ordine di apertura
    topLayer() {
        const z = id => this.VIEWS.includes(id) ? -1 : parseInt(getComputedStyle(document.getElementById(id)).zIndex) || 0;
        return this.layers.reduce((top, id) => (z(id) >= z(top) ? id : top));
    },

    // Chiude un livello. Restituisce false se prima serve la conferma dell'utente
    closeLayer(id, force = false) {
        if (!force && this.hasUnsavedChanges(id)) {
            this.showConfirm("Uscire senza salvare?", "Le modifiche che hai fatto andranno perse.", () => this.closeLayer(id, true));
            return false;
        }
        if (id === 'camera-container') this.stopScanner();
        else if (this.VIEWS.includes(id)) this.goHome();
        else this.closeModal(id);
        return true;
    },

    // --- MODIFICHE NON SALVATE ---
    readFormState(id) {
        const el = document.getElementById(id);
        // Le impostazioni delle notifiche si salvano da sole
        const fields = [...el.querySelectorAll('input, textarea, select')].filter(f => !f.closest('#push-settings'));
        return JSON.stringify([
            fields.map(f => (f.type === 'checkbox' ? f.checked : f.value)),
            [...el.querySelectorAll('.selected')].map(b => b.textContent.trim()),
            [...el.querySelectorAll('img')].map(i => (i.getAttribute('src') || '').length)
        ]);
    },
    hasUnsavedChanges(id) {
        return this.layers.includes(id) && this.FORM_LAYERS.includes(id) && this.layerSnapshots[id] !== this.readFormState(id);
    },

    // --- SCORRIMENTI CON IL DITO ---
    // Dal bordo dello schermo: indietro. Al centro, nella scheda di un profilo: profilo precedente/successivo
    initSwipe() {
        let start = null;
        document.addEventListener('touchstart', e => {
            // Con due dita (zoom) o con una finestra aperta non è uno scorrimento tra schermate
            const free = e.touches.length === 1 && !this.isBusy() && !this.layers.some(id => !this.VIEWS.includes(id));
            start = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        }, { passive: true });
        // Il telefono ha preso il controllo del gesto (es. il suo "indietro")
        document.addEventListener('touchcancel', () => { start = null; }, { passive: true });
        document.addEventListener('touchend', e => {
            if (!start) return;
            const from = start;
            start = null;
            this.handleSwipe(from, e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        }, { passive: true });
    },
    // Scorrimento orizzontale deciso: non uno verticale un po' storto
    isHorizontalSwipe(diffX, diffY, min) {
        return Math.abs(diffX) >= min && Math.abs(diffX) > Math.abs(diffY) * 1.5;
    },
    handleSwipe(from, endX, endY) {
        const diffX = endX - from.x;
        if (!this.isHorizontalSwipe(diffX, endY - from.y, 60)) return;

        const EDGE = 40; // pixel dal bordo
        const fromLeft = from.x < EDGE, fromRight = from.x > window.innerWidth - EDGE;
        if (fromLeft || fromRight) {
            const inward = fromLeft ? diffX > 0 : diffX < 0;
            if (inward && this.currentView() !== 'view-profiles') this.goBack();
            return;
        }

        if (this.currentView() !== 'view-medications') return;
        const index = this.data.profiles.findIndex(p => p.id === this.currentProfileId);
        const next = index < 0 ? null : this.data.profiles[index + (diffX > 0 ? -1 : 1)];
        if (next) this.openProfile(next.id);
    }
});
