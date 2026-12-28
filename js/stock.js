// MedicinePro - stock.js
// Scorte, Lista Farmaci, Farmaci con Ricetta, Farmaci da Banco, ricezione, schermata "Al Banco"
//
// med.prescription: true = con ricetta, false = libero, undefined = non ancora specificato
//
// Percorso di un farmaco CON RICETTA: da richiedere (scorta bassa, oppure aggiunto a mano:
//   isOTCOrdered) -> richiesto al medico (isOrdered) -> ricevuto
// Percorso di un farmaco LIBERO: scorta bassa -> nella lista da banco (isOTCOrdered) -> ricevuto
// otcOrderQty = numero di confezioni. I campi sono uguali su tutte le fasce (stesso sharedId).

Object.assign(app, {
    // --- STATO DI UN FARMACO ---
    // Scorta sotto la soglia minima, non già ordinato e non sospeso
    needsReorder(m) {
        return m.minQty > 0 && m.boxQty <= m.minQty && !m.isOrdered && !this.isSuspended(m);
    },
    isUnspecified(m) {
        return typeof m.prescription !== 'boolean';
    },
    // Con ricetta, da chiedere al medico
    isToRequest(m) {
        return m.prescription === true && !m.isOrdered && (!!m.isOTCOrdered || this.needsReorder(m));
    },
    // Libero, nella lista da banco
    isInOTCList(m) {
        return m.prescription === false && !!m.isOTCOrdered;
    },
    getOrderQty(m) {
        return Math.max(1, parseInt(m.otcOrderQty) || 1);
    },
    // Un farmaco preso in più fasce orarie compare più volte (stesso sharedId): tienine uno
    uniqueBySharedId(meds) {
        const seen = new Set();
        return meds.filter(m => {
            if (seen.has(m.sharedId)) return false;
            seen.add(m.sharedId);
            return true;
        });
    },
    // Farmaci distinti di un profilo che rispettano una condizione
    pickMeds(profile, test) {
        return this.uniqueBySharedId(profile.meds.filter(test));
    },
    countMeds(test) {
        return this.data.profiles.reduce((n, p) => n + this.pickMeds(p, test).length, 0);
    },
    findBySharedId(sharedId) {
        for (const profile of this.data.profiles) {
            const med = profile.meds.find(m => m.sharedId === sharedId);
            if (med) return { profile, med };
        }
        return null;
    },
    // Modifica tutte le fasce del farmaco, salva e aggiorna ciò che è a schermo
    updateOrder(sharedId, changes) {
        this.data.profiles.forEach(p => p.meds.forEach(m => {
            if (m.sharedId === sharedId) Object.assign(m, changes);
        }));
        this.saveData();
        this.refreshOrderViews();
    },
    refreshOrderViews() {
        const isOpen = id => !document.getElementById(id).classList.contains('hidden');
        if (isOpen('modal-shopping-list')) this.renderShoppingList();
        if (isOpen('modal-otc-list')) this.renderPickList();
        if (isOpen('modal-prescription')) this.renderPrescriptionChoice();
        this.updateShoppingBtnState();
        if (this.currentView() === 'view-profiles') this.renderProfiles();
        else if (this.currentProfileId) this.renderMedications();
    },

    // --- CON RICETTA O LIBERO? ---
    prescriptionTarget: null, // { sharedId, then }: scelta per un solo farmaco, poi si prosegue

    openPrescriptionChoice(target = null) {
        this.prescriptionTarget = target;
        this.renderPrescriptionChoice();
        this.showModal('modal-prescription');
    },
    renderPrescriptionChoice() {
        const target = this.prescriptionTarget;
        // Lo stesso farmaco in più profili si sceglie una volta sola
        const groups = new Map();
        this.data.profiles.forEach(p => this.pickMeds(p, m => this.isUnspecified(m) && (!target || m.sharedId === target.sharedId)).forEach(m => {
            const key = m.name.trim().toLowerCase();
            if (!groups.has(key)) groups.set(key, { med: m, people: [] });
            groups.get(key).people.push(p.nickname || p.name);
        }));
        document.getElementById('prescription-list').innerHTML = [...groups.values()]
            .sort((a, b) => a.med.name.localeCompare(b.med.name))
            .map(({ med, people }) => `<div class="bg-white border border-slate-200 rounded-xl p-3">
                <p class="font-bold text-slate-800 text-sm break-words">${this.escapeHTML(med.name)}</p>
                <p class="text-xs text-slate-500">${this.escapeHTML([med.type, people.join(', ')].filter(Boolean).join(' • '))}</p>
                ${this.buildPrescriptionButtons(med)}
            </div>`).join('');
    },
    buildPrescriptionButtons(med) {
        return `<div class="grid grid-cols-2 gap-2 mt-2">
            <button onclick="app.setPrescription('${med.sharedId}', true)" class="py-2.5 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200"><i class="fa-solid fa-file-prescription mr-1"></i> Con ricetta</button>
            <button onclick="app.setPrescription('${med.sharedId}', false)" class="py-2.5 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200"><i class="fa-solid fa-basket-shopping mr-1"></i> Libero</button>
        </div>`;
    },
    setPrescription(sharedId, value) {
        const found = this.findBySharedId(sharedId);
        if (!found) return;
        const name = found.med.name.trim().toLowerCase();
        // Vale anche per lo stesso farmaco negli altri profili, se non ancora specificato
        this.data.profiles.forEach(p => p.meds.forEach(m => {
            if (m.sharedId === sharedId || (this.isUnspecified(m) && m.name.trim().toLowerCase() === name)) m.prescription = value;
        }));
        const archived = (this.data.drugDb || []).find(d => d.name.trim().toLowerCase() === name);
        if (archived) archived.prescription = value;
        this.saveData();

        // Scelta fatta da un'altra finestra: nessun seguito
        const chooser = !document.getElementById('modal-prescription').classList.contains('hidden');
        const target = chooser ? this.prescriptionTarget : null;
        const done = target ? target.sharedId === sharedId : this.countMeds(m => this.isUnspecified(m)) === 0;
        if (done) {
            this.prescriptionTarget = null;
            this.closeModal('modal-prescription');
        }
        this.refreshOrderViews();
        if (target && done) target.then();
    },
    // Avviso nelle finestre e in Gestione Farmaci finché resta qualcosa da specificare
    buildUnspecifiedNotice() {
        const n = this.countMeds(m => this.isUnspecified(m));
        if (n === 0) return '';
        return `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <p class="text-xs text-amber-900"><b>${n === 1 ? '1 farmaco da specificare' : `${n} farmaci da specificare`}.</b> Indica se ${n === 1 ? 'serve' : 'servono'} la ricetta: senza questa scelta non ${n === 1 ? 'compare' : 'compaiono'} tra quelli con ricetta né tra quelli da banco.</p>
            <button onclick="app.openPrescriptionChoice()" class="w-full mt-2 py-2.5 rounded-lg text-xs font-bold bg-amber-500 text-white">Specifica ora</button>
        </div>`;
    },

    // --- AGGIUNTA MANUALE ---
    // Carrello sulla scheda del farmaco
    quickAddToShoppingList(medId) {
        const profile = this.data.profiles.find(p => p.id === this.currentProfileId);
        const med = profile && profile.meds.find(m => m.id === medId);
        if (!med) return;

        if (this.isUnspecified(med)) {
            this.openPrescriptionChoice({ sharedId: med.sharedId, then: () => this.quickAddToShoppingList(medId) });
            return;
        }
        const where = med.prescription ? 'Farmaci con Ricetta' : 'Farmaci da Banco';
        if (med.isOrdered) {
            this.showAlert("Già richiesto", `${med.name} è già tra i farmaci in arrivo.`);
            return;
        }
        if (med.isOTCOrdered) {
            this.showAlert("Già in lista", `${med.name} è già in "${where}".`);
            return;
        }
        this.showConfirm(
            "Aggiungi alla lista",
            `Vuoi aggiungere <b>${this.escapeHTML(med.name)}</b> a "${where}"?`,
            () => {
                this.updateOrder(med.sharedId, { isOTCOrdered: true, otcOrderQty: this.getOrderQty(med) });
                this.showAlert("Aggiunto", `${med.name} è in "${where}".`);
            }
        );
    },
    adjustOrderQty(sharedId, delta) {
        const found = this.findBySharedId(sharedId);
        if (found) this.updateOrder(sharedId, { otcOrderQty: Math.max(1, this.getOrderQty(found.med) + delta) });
    },
    removeFromList(sharedId) {
        const found = this.findBySharedId(sharedId);
        if (!found) return;
        this.showConfirm("Rimuovi", `Rimuovere <b>${this.escapeHTML(found.med.name)}</b> dalla lista?`,
            () => this.updateOrder(sharedId, { isOTCOrdered: false, otcOrderQty: 1 }));
    },

    // --- PEZZI COMUNI ALLE LISTE ---
    describeStock(med) {
        const qty = parseFloat(med.boxQty) || 0;
        const text = qty > 0 ? `Ne restano ${qty}` : 'Scorta finita';
        return this.needsReorder(med) ? `<span class="font-bold text-orange-600">${text}</span>` : (med.minQty > 0 || qty > 0 ? text : '');
    },
    buildOrderRow(med, controls, note = '') {
        const info = [this.describeStock(med), note].filter(Boolean).join(' • ');
        return `<div class="py-2.5 border-b border-slate-100 last:border-0">
            <p class="font-bold text-slate-800 text-sm break-words">${this.escapeHTML(med.name)}</p>
            ${info ? `<p class="text-xs text-slate-500">${info}</p>` : ''}
            <div class="flex items-center gap-2 mt-1.5">${controls}</div>
        </div>`;
    },
    buildQtyControl(med) {
        const btn = (delta, icon, label) => `<button onclick="app.adjustOrderQty('${med.sharedId}', ${delta})" aria-label="${label}" class="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 text-xs"><i class="fa-solid ${icon}"></i></button>`;
        return `<span class="flex items-center gap-1 mr-auto">${btn(-1, 'fa-minus', 'Una confezione in meno')}
            <span class="min-w-[4.5rem] text-center text-xs font-bold text-slate-700">${this.getOrderQty(med)} conf.</span>${btn(1, 'fa-plus', 'Una confezione in più')}</span>`;
    },
    buildTrashButton(onclick, label) {
        return `<button onclick="${onclick}" aria-label="${label}" class="w-9 h-9 rounded-lg bg-red-50 text-red-600 border border-red-100 text-xs"><i class="fa-solid fa-trash-can"></i></button>`;
    },
    buildReceiveButton(med) {
        return `<button onclick="app.receiveMedication('${med.id}')" class="h-9 px-3 rounded-lg bg-emerald-600 text-white font-bold text-xs"><i class="fa-solid fa-check mr-1"></i> Ricevi</button>`;
    },
    buildOrderBox(kind, title, content) {
        const COLORS = {
            rx: ['border-rose-200', 'bg-rose-50 text-rose-700', 'fa-file-prescription'],
            otc: ['border-indigo-200', 'bg-indigo-50 text-indigo-700', 'fa-basket-shopping'],
            ask: ['border-amber-200', 'bg-amber-50 text-amber-800', 'fa-circle-question'],
            arriving: ['border-emerald-200', 'bg-emerald-50 text-emerald-700', 'fa-truck-fast']
        };
        const [border, head, icon] = COLORS[kind];
        return `<div class="bg-white rounded-xl border ${border} overflow-hidden mb-3" data-order-box="${kind}">
            <p class="px-3 py-2 text-xs font-bold ${head}"><i class="fa-solid ${icon} mr-1"></i> ${title}</p>
            <div class="px-3 pb-3">${content}</div>
        </div>`;
    },
    buildProfileTitle(profile) {
        return `<h4 class="font-bold text-slate-800 text-sm mb-2 mt-1"><i class="fa-solid fa-user text-slate-400 mr-1"></i> ${this.escapeHTML(profile.name)}</h4>`;
    },
    buildEmptyList(icon, title, text) {
        return `<div class="text-center py-8 text-slate-500"><i class="fa-solid ${icon} text-3xl text-slate-300 mb-3"></i>
            <p class="font-bold text-slate-700">${title}</p><p class="text-sm px-4">${text}</p></div>`;
    },

    // --- LISTA FARMACI: tutto ciò che va riordinato, profilo per profilo ---
    openShoppingListModal() {
        this.renderShoppingList();
        this.showModal('modal-shopping-list');
        document.getElementById('shopping-list-content').scrollTop = 0;
    },
    renderShoppingList() {
        const blocks = this.data.profiles.map(profile => {
            const boxes = this.buildRequestBox(profile) + this.buildFreeBox(profile) + this.buildAskBox(profile) + this.buildArrivingBox(profile);
            return boxes ? `<section class="mb-5">${this.buildProfileTitle(profile)}${boxes}</section>` : '';
        }).join('');
        document.getElementById('shopping-list-content').innerHTML = blocks
            || this.buildEmptyList('fa-basket-shopping', 'Tutto in ordine', 'Non ci sono farmaci da ordinare o in arrivo.');
    },
    // Con ricetta: elenco e richiesta al medico del profilo
    buildRequestBox(profile) {
        const meds = this.pickMeds(profile, m => this.isToRequest(m));
        if (meds.length === 0) return '';
        const rows = meds.map(m => this.buildOrderRow(m, this.buildQtyControl(m)
            // Con la scorta bassa resta comunque da richiedere: non c'è nulla da togliere
            + (this.needsReorder(m) ? '' : this.buildTrashButton(`app.removeFromList('${m.sharedId}')`, 'Rimuovi')))).join('');
        return this.buildOrderBox('rx', 'Con ricetta: da richiedere al medico', rows + this.buildDoctorRequest(profile, meds));
    },
    // Liberi: quelli in esaurimento e quelli già nella lista da banco
    buildFreeBox(profile) {
        const meds = this.pickMeds(profile, m => m.prescription === false && !m.isOrdered && (m.isOTCOrdered || this.needsReorder(m)));
        if (meds.length === 0) return '';
        const missing = meds.filter(m => !m.isOTCOrdered);
        const rows = meds.map(m => m.isOTCOrdered
            ? this.buildOrderRow(m, `<span class="text-xs font-bold text-emerald-700 mr-auto"><i class="fa-solid fa-check mr-1"></i>Nella lista da banco: ${this.getOrderQty(m)} conf.</span>`)
            : this.buildOrderRow(m, this.buildQtyControl(m)
                + `<button onclick="app.addToOTCList('${m.sharedId}')" class="h-9 px-3 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-xs"><i class="fa-solid fa-plus mr-1"></i> In lista</button>`)).join('');
        const buttons = (missing.length > 1 ? `<button onclick="app.addAllToOTCList('${profile.id}')" class="w-full mt-2 py-2.5 rounded-lg bg-indigo-600 text-white font-bold text-xs">Metti tutti nella lista da banco</button>` : '')
            + (missing.length < meds.length ? '<button onclick="app.openPickList(\'otc\')" class="w-full mt-2 py-2.5 rounded-lg bg-white text-indigo-700 border border-indigo-200 font-bold text-xs">Apri Farmaci da Banco</button>' : '');
        return this.buildOrderBox('otc', 'Liberi: da comprare senza ricetta', rows + buttons);
    },
    // In esaurimento o già in lista, ma senza sapere se serve la ricetta
    buildAskBox(profile) {
        const meds = this.pickMeds(profile, m => this.isUnspecified(m) && !m.isOrdered && (m.isOTCOrdered || this.needsReorder(m)));
        if (meds.length === 0) return '';
        return this.buildOrderBox('ask', 'Serve la ricetta?', meds.map(m => `<div class="py-2.5 border-b border-slate-100 last:border-0">
            <p class="font-bold text-slate-800 text-sm break-words">${this.escapeHTML(m.name)}</p>
            <p class="text-xs text-slate-500">${this.describeStock(m)}</p>${this.buildPrescriptionButtons(m)}</div>`).join(''));
    },
    buildArrivingBox(profile) {
        const meds = this.pickMeds(profile, m => m.isOrdered);
        if (meds.length === 0) return '';
        const note = '<p class="text-xs text-slate-500 pt-2">Tocca "Ricevi" quando li ritiri: la scorta si aggiorna.</p>';
        return this.buildOrderBox('arriving', 'Richiesti, in arrivo', note + meds.map(m => this.buildOrderRow(m,
            `<span class="mr-auto text-xs font-bold text-slate-600">${this.getOrderQty(m)} conf.</span>`
            + this.buildTrashButton(`app.askConfirmRestore('${m.sharedId}')`, 'Annulla la richiesta') + this.buildReceiveButton(m),
            m.prescription === true ? 'Con ricetta' : (m.prescription === false ? 'Libero' : ''))).join(''));
    },
    addToOTCList(sharedId) {
        this.updateOrder(sharedId, { isOTCOrdered: true });
    },
    addAllToOTCList(profileId) {
        const profile = this.data.profiles.find(p => p.id === profileId);
        if (!profile) return;
        profile.meds.forEach(m => { if (m.prescription === false && this.needsReorder(m)) m.isOTCOrdered = true; });
        this.saveData();
        this.refreshOrderViews();
    },

    // --- RICHIESTA AL MEDICO ---
    // Testo precompilato del messaggio WhatsApp
    buildOrderMessage(profile, meds) {
        // Se il nome contiene già il titolo ("Dott. Rossi", "Dott.ssa Bianchi", "Dr. Verdi") non lo ripete
        const docName = ((profile.doctor && profile.doctor.name) || '').trim();
        const hasTitle = /^(dott|dottor|dottoressa|dr|dr\.ssa|prof)\b/i.test(docName);
        const list = meds.map(m => `- ${m.name}${this.getOrderQty(m) > 1 ? ` (${this.getOrderQty(m)} confezioni)` : ''}\n`).join('');
        return `👋 Buongiorno ${hasTitle ? docName : ('Dott. ' + docName).trim()},\n`
            + `Sono ${profile.name}, avrei bisogno della ricetta per i seguenti farmaci:\n\n${list}\nGrazie mille.`;
    },
    buildDoctorRequest(profile, meds) {
        const doctor = profile.doctor || {};
        const phone = String(doctor.phoneMobile || doctor.phoneStudio || '').replace(/[^0-9+]/g, '');
        const full = 'block w-full mt-2 py-2.5 rounded-lg font-bold text-xs text-center';
        let html = '';
        if (doctor.phoneWa) {
            html += `<div data-request>
                <button onclick="app.toggleOrderEditor(this)" class="${full} bg-green-600 text-white"><i class="fa-brands fa-whatsapp mr-1"></i> Prepara messaggio per il medico</button>
                <div class="hidden mt-2">
                    <textarea rows="8" aria-label="Messaggio per il medico" class="w-full p-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none resize-none text-slate-700">${this.escapeHTML(this.buildOrderMessage(profile, meds))}</textarea>
                    <div class="grid grid-cols-2 gap-2 mt-1">
                        <button onclick="app.toggleOrderEditor(this)" class="py-2.5 bg-white text-slate-600 border border-slate-300 rounded-lg font-bold text-xs">Annulla</button>
                        <button onclick="app.sendCustomOrder('${profile.id}', this)" class="py-2.5 bg-green-600 text-white rounded-lg font-bold text-xs"><i class="fa-regular fa-paper-plane mr-1"></i> Invia</button>
                    </div>
                </div>
            </div>`;
        } else {
            if (phone) html += `<a href="tel:${phone}" class="${full} bg-teal-600 text-white"><i class="fa-solid fa-phone mr-1"></i> Chiama il medico</a>`;
            html += `<button onclick="app.addDoctorNumber('${profile.id}')" class="${full} bg-white text-slate-700 border border-slate-300"><i class="fa-brands fa-whatsapp mr-1"></i> Aggiungi il numero WhatsApp del medico</button>`;
        }
        return html + `<button onclick="app.markAsRequested('${profile.id}')" class="${full} bg-rose-50 text-rose-700 border border-rose-200">Ricetta già richiesta</button>`;
    },
    addDoctorNumber(profileId) {
        this.closeModal('modal-otc-list');
        this.closeModal('modal-shopping-list');
        this.openDoctorModal(profileId);
    },
    // Mostra il messaggio al posto del pulsante, e viceversa
    toggleOrderEditor(btn) {
        [...btn.closest('[data-request]').children].forEach(el => el.classList.toggle('hidden'));
    },
    sendCustomOrder(profileId, btn) {
        const profile = this.data.profiles.find(p => p.id === profileId);
        if (!profile) return;
        const text = btn.closest('[data-request]').querySelector('textarea').value;
        window.open(`https://wa.me/${this.toWhatsAppNumber(profile.doctor.phoneWa)}?text=${encodeURIComponent(text)}`, '_blank');
        this.markAsRequested(profileId);
    },
    // I farmaci da richiedere del profilo passano tra quelli in arrivo
    markAsRequested(profileId) {
        const profile = this.data.profiles.find(p => p.id === profileId);
        if (!profile) return;
        profile.meds.filter(m => this.isToRequest(m)).forEach(m => {
            m.isOrdered = true;
            m.isOTCOrdered = false;
        });
        this.saveData();
        this.refreshOrderViews();
    },
    askConfirmRestore(sharedId) {
        const found = this.findBySharedId(sharedId);
        if (!found) return;
        this.showConfirm("Annulla richiesta", `Togliere <b>${this.escapeHTML(found.med.name)}</b> dai farmaci in arrivo?<br>Se la scorta è bassa tornerà tra quelli da ordinare.`,
            () => this.updateOrder(sharedId, { isOrdered: false }));
    },

    // --- COPIA E CONDIVIDI ---
    getShoppingListText() {
        const GROUPS = [
            ['Con ricetta', m => this.isToRequest(m)],
            ['Liberi', m => m.prescription === false && !m.isOrdered && (m.isOTCOrdered || this.needsReorder(m))],
            ['Da specificare', m => this.isUnspecified(m) && !m.isOrdered && (m.isOTCOrdered || this.needsReorder(m))]
        ];
        const people = this.data.profiles.map(profile => {
            const parts = GROUPS.map(([title, test]) => {
                const meds = this.pickMeds(profile, test);
                return meds.length ? `_${title}_\n` + meds.map(m => this.orderLine(m)).join('') : '';
            }).filter(Boolean);
            return parts.length ? `👤 *${profile.name}*\n${parts.join('')}\n` : '';
        }).join('');
        if (!people) return "Tutte le scorte sono sufficienti o i farmaci sono già stati ordinati! ✅";
        return `🛒 *LISTA FARMACI* 🛒\n\n${people}--------------------------\nGenerato con MedicinePro`;
    },
    orderLine(m) {
        return `- ${m.name}${this.getOrderQty(m) > 1 ? ` (x${this.getOrderQty(m)})` : ''}\n`;
    },
    copyShoppingList() {
        navigator.clipboard.writeText(this.getShoppingListText()).then(() => {
            this.showAlert("Copiato", "La lista completa è stata copiata negli appunti!");
        }).catch(err => {
            console.error('Errore copia', err);
            this.showAlert("Errore", "Impossibile copiare negli appunti.");
        });
    },
    shareShoppingList() {
        if (navigator.share) {
            navigator.share({ title: 'Lista Farmaci', text: this.getShoppingListText() }).catch(() => { /* condivisione annullata */ });
        } else {
            this.copyShoppingList();
        }
    },

    // --- FARMACI CON RICETTA ('rx') E FARMACI DA BANCO ('otc'): stessa finestra ---
    pickKind: 'otc',

    openPickList(kind) {
        this.pickKind = kind;
        document.getElementById('otc-search').value = '';
        this.renderPickList();
        this.showModal('modal-otc-list');
        document.getElementById('pick-body').scrollTop = 0;
    },
    renderPickList() {
        const rx = this.pickKind === 'rx';
        document.getElementById('pick-header').className = `p-4 border-b flex justify-between items-center shrink-0 ${rx ? 'bg-rose-50 border-rose-100' : 'bg-indigo-50 border-indigo-100'}`;
        document.getElementById('pick-icon').className = `w-10 h-10 rounded-full flex items-center justify-center border ${rx ? 'bg-rose-100 text-rose-600 border-rose-200' : 'bg-indigo-100 text-indigo-600 border-indigo-200'}`;
        document.getElementById('pick-icon').innerHTML = `<i class="fa-solid ${rx ? 'fa-file-prescription' : 'fa-basket-shopping'}"></i>`;
        document.getElementById('pick-title').textContent = rx ? 'Farmaci con Ricetta' : 'Farmaci da Banco';
        document.getElementById('pick-subtitle').textContent = rx ? 'Richieste al medico' : 'Senza ricetta';
        document.getElementById('pick-notice').innerHTML = this.buildUnspecifiedNotice();
        document.getElementById('pick-active').innerHTML = rx ? this.buildRxActive() : this.buildOTCActive();

        const all = this.data.profiles.flatMap(p => this.pickMeds(p, m => m.prescription === rx).map(med => ({ med, profile: p })))
            .sort((a, b) => a.med.name.localeCompare(b.med.name));
        document.getElementById('otc-all-list').innerHTML = all.map(({ med, profile }) => {
            const state = med.isOrdered ? 'In arrivo' : (med.isOTCOrdered || this.isToRequest(med) ? 'In lista' : '');
            return `<button onclick="app.openOTCPurchaseModal('${med.id}')" data-name="${this.escapeHTML(med.name)}" class="otc-item w-full text-left bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3">
                <span class="flex-1 min-w-0"><span class="block font-bold text-slate-700 text-sm break-words">${this.escapeHTML(med.name)}</span>
                <span class="block text-xs text-slate-500">${[this.escapeHTML(profile.nickname || profile.name), this.describeStock(med)].filter(Boolean).join(' • ')}</span></span>
                ${state ? `<span class="text-xs font-bold text-emerald-700 shrink-0">${state}</span>` : '<i class="fa-solid fa-plus text-slate-400 text-xs"></i>'}
            </button>`;
        }).join('') || `<p class="text-center text-slate-500 text-xs py-4">${rx ? 'Nessun farmaco segnato "con ricetta".' : 'Nessun farmaco segnato come libero.'}</p>`;
        this.filterOTCList();
    },
    buildRxActive() {
        return this.data.profiles.map(profile => {
            const boxes = this.buildRequestBox(profile)
                + this.buildArrivingBox({ ...profile, meds: profile.meds.filter(m => m.prescription === true) });
            return boxes ? `<section class="mb-4">${this.buildProfileTitle(profile)}${boxes}</section>` : '';
        }).join('');
    },
    buildOTCActive() {
        const lists = this.data.profiles.map(profile => {
            const meds = this.pickMeds(profile, m => this.isInOTCList(m));
            if (meds.length === 0) return '';
            return this.buildProfileTitle(profile) + this.buildOrderBox('otc', 'Da comprare', meds.map(m => this.buildOrderRow(m,
                this.buildQtyControl(m) + this.buildTrashButton(`app.removeFromList('${m.sharedId}')`, 'Rimuovi') + this.buildReceiveButton(m))).join(''));
        }).join('');
        if (!lists) return '';
        return lists + `<div class="grid grid-cols-2 gap-2 mb-2">
            <button onclick="app.shareOTCListWhatsApp()" class="py-2.5 bg-green-600 text-white font-bold rounded-lg text-xs"><i class="fa-brands fa-whatsapp mr-1"></i> Prepara Messaggio</button>
            <button onclick="app.openPharmacyMode()" class="py-2.5 bg-indigo-600 text-white font-bold rounded-lg text-xs"><i class="fa-solid fa-expand mr-1"></i> Al Banco</button>
        </div>`;
    },
    filterOTCList() {
        const term = document.getElementById('otc-search').value.trim().toLowerCase();
        document.querySelectorAll('.otc-item').forEach(item => item.classList.toggle('hidden', !item.dataset.name.toLowerCase().includes(term)));
    },
    openOTCPurchaseModal(medId) {
        const med = this.data.profiles.flatMap(p => p.meds).find(m => m.id === medId);
        if (!med) return;
        if (med.isOrdered) {
            this.showAlert("In arrivo", `${med.name} è già stato richiesto.\nTocca "Ricevi" quando lo ritiri.`);
            return;
        }
        document.getElementById('otc-detail-name').textContent = med.name;
        document.getElementById('otc-detail-form').textContent = med.category || "Forma non specificata";
        document.getElementById('otc-detail-dose').textContent = med.dose || "N/D";
        document.getElementById('otc-detail-usage').textContent = med.usage || "Nessuna descrizione disponibile.";
        document.getElementById('otc-qty-input').value = this.getOrderQty(med);
        document.getElementById('btn-confirm-otc-buy').onclick = () => this.confirmOTCPurchase(med.sharedId);
        this.showModal('modal-otc-detail');
    },
    adjustOTCQty(delta) {
        const input = document.getElementById('otc-qty-input');
        input.value = Math.max(1, (parseInt(input.value) || 1) + delta);
    },
    confirmOTCPurchase(sharedId) {
        const qty = Math.max(1, parseInt(document.getElementById('otc-qty-input').value) || 1);
        this.closeModal('modal-otc-detail');
        document.getElementById('otc-search').value = '';
        this.updateOrder(sharedId, { isOTCOrdered: true, otcOrderQty: qty });
        document.getElementById('pick-body').scrollTop = 0; // in alto c'è la lista appena aggiornata
    },

    // --- RICEZIONE ---
    calculateTotalStock() {
        const blisters = parseFloat(document.getElementById('med-blister-count').value);
        const pills = parseFloat(document.getElementById('med-pills-per-blister').value);
        const previewBox = document.getElementById('calc-preview');

        if (!isNaN(blisters) && !isNaN(pills) && blisters > 0 && pills > 0) {
            const total = blisters * pills;
            document.getElementById('med-box-qty').value = total;
            previewBox.textContent = total;

            // Feedback visivo
            const totalInput = document.getElementById('med-box-qty');
            totalInput.classList.add('bg-blue-50', 'text-blue-600');
            setTimeout(() => totalInput.classList.remove('bg-blue-50', 'text-blue-600'), 500);
        } else {
            previewBox.textContent = "0";
        }
    },
    receiveMedication(medId) {
        const med = this.data.profiles.flatMap(p => p.meds).find(m => m.id === medId);
        if (!med) return;

        // Contenuto di UNA scatola
        let oneBoxContent, configText;
        if (med.blisterCount > 0 && med.pillsPerBlister > 0) {
            oneBoxContent = med.blisterCount * med.pillsPerBlister;
            configText = `${med.blisterCount} blister × ${med.pillsPerBlister} compresse\n= ${oneBoxContent} unità per scatola`;
        } else {
            // Fallback se non configurato
            oneBoxContent = med.minQty > 0 ? Math.max(20, med.minQty * 2) : 20;
            configText = `Configurazione standard (non impostata)\n= ${oneBoxContent} unità per scatola`;
        }

        this.tempReceiveData = { sharedId: med.sharedId, oneBoxContent };
        document.getElementById('receive-qty-input').value = this.getOrderQty(med);
        document.getElementById('receive-med-name').textContent = med.name;
        document.getElementById('receive-config-info').innerText = configText; // innerText gestisce \n
        this.showModal('modal-receive');
    },
    adjustReceiveQty(delta) {
        const input = document.getElementById('receive-qty-input');
        input.value = Math.max(1, (parseInt(input.value) || 1) + delta);
    },
    confirmReceive() {
        this.closeModal('modal-receive');
        const data = this.tempReceiveData;
        this.tempReceiveData = null;
        const found = data && this.findBySharedId(data.sharedId);
        if (!found) return;

        const numBoxes = Math.max(1, parseInt(document.getElementById('receive-qty-input').value) || 1);
        const totalToAdd = data.oneBoxContent * numBoxes;
        this.updateOrder(data.sharedId, {
            boxQty: (parseFloat(found.med.boxQty) || 0) + totalToAdd,
            isOrdered: false, isOTCOrdered: false, otcOrderQty: 1
        });
        this.showAlert("Magazzino Aggiornato",
            `Ho aggiunto ${totalToAdd} unità (${numBoxes} ${numBoxes === 1 ? 'scatola' : 'scatole'}) al magazzino.`);
    },

    // --- FARMACIA: messaggio e schermata "Al Banco" (solo farmaci liberi) ---
    shareOTCListWhatsApp() {
        const people = this.data.profiles.map(profile => {
            const meds = this.pickMeds(profile, m => this.isInOTCList(m));
            return meds.length ? `👤 *${profile.name}*\n${meds.map(m => this.orderLine(m)).join('')}\n` : '';
        }).join('');
        if (!people) {
            this.showAlert("Lista Vuota", "Non hai selezionato nessun farmaco da acquistare.");
            return;
        }
        const text = `💊 *LISTA FARMACI DA ACQUISTARE* 💊\n\n${people}Grazie!`;
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    },
    openPharmacyMode() {
        const meds = this.data.profiles.flatMap(p => this.pickMeds(p, m => this.isInOTCList(m)))
            .sort((a, b) => a.name.localeCompare(b.name));
        if (meds.length === 0) {
            this.showAlert("Lista Vuota", "Aggiungi dei farmaci a \"Farmaci da Banco\" prima di andare in farmacia.");
            return;
        }
        // Grafica grande e leggibile: lo schermo si mostra al farmacista
        document.getElementById('pharmacy-view-content').innerHTML = meds.map(med => `
            <div class="bg-white p-5 rounded-2xl border-l-8 border-indigo-500 shadow-sm flex justify-between items-center">
                <div class="min-w-0">
                    <h2 class="text-2xl font-bold text-slate-800 leading-tight mb-1 break-words">${this.escapeHTML(med.name)}</h2>
                    <p class="text-slate-500 font-medium text-sm uppercase tracking-wide">${this.escapeHTML(med.type || 'Categoria non specificata')}</p>
                </div>
                <div class="flex flex-col items-center justify-center bg-indigo-50 text-indigo-700 w-16 h-16 rounded-xl border border-indigo-100 shrink-0 ml-4">
                    <span class="text-xs font-bold uppercase opacity-70">Qta</span>
                    <span class="text-3xl font-black">${this.getOrderQty(med)}</span>
                </div>
            </div>`).join('');
        this.showModal('modal-pharmacy-view');
    },

    // --- GESTIONE FARMACI: numeri sotto i pulsanti ---
    updateShoppingBtnState() {
        const low = this.countMeds(m => !m.isOrdered && (m.isOTCOrdered || this.needsReorder(m)));
        const arriving = this.countMeds(m => m.isOrdered);
        const request = this.countMeds(m => this.isToRequest(m));
        const rxArriving = this.countMeds(m => m.prescription === true && m.isOrdered);
        const otc = this.countMeds(m => this.isInOTCList(m));
        const describe = (parts, none) => parts.filter(([n]) => n > 0).map(([n, text]) => `${n} ${text}`).join(' • ') || none;

        document.getElementById('shopping-btn-subtitle').textContent = describe([[low, 'da ordinare'], [arriving, 'in arrivo']], 'Niente da ordinare');
        document.getElementById('rx-btn-subtitle').textContent = describe([[request, 'da richiedere'], [rxArriving, 'in arrivo']], 'Nessuna richiesta');
        document.getElementById('otc-btn-subtitle').textContent = describe([[otc, 'da comprare']], 'Lista vuota');
        document.getElementById('management-notice').innerHTML = this.buildUnspecifiedNotice();
    }
});
