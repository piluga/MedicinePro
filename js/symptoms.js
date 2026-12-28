// MedicinePro - symptoms.js
// "Come ti senti?": dai sintomi ai farmaci che la persona ha GIÀ inserito
//
// Non consiglia farmaci nuovi né dosi. Tutto avviene sul telefono: nessun dato esce dall'app.
// Ordine: 1. segnali di allarme (112) 2. farmaci al bisogno 3. terapia fissa 4. medico e diario.

// Gruppi di farmaci riconosciuti dal nome commerciale o dal principio attivo (testo normalizzato)
const DRUG_NAMES = {
    // Aspirina a basso dosaggio e altri anticoagulanti: mai proposti per un sintomo
    anticoagulant: /\b(cardioaspirin|aspirinetta|ascriptin|cardirene|coumadin|warfarin|sintrom|eliquis|apixaban|xarelto|rivaroxaban|pradaxa|dabigatran|lixiana|edoxaban|plavix|clopidogrel|brilique|ticagrelor|clexane|enoxaparin|eparina)/,
    nsaid: /\b(oki|ketoprofen|artrosilene|orudis|ibuprofen|brufen|moment|momendol|nurofen|buscofen|spididol|cibalgina|naprossen|naproxen|synflex|aleve|aulin|nimesulid|voltaren|dicloreum|diclofenac|aspirina|acido acetilsalicilico|vivin|toradol|ketorolac|lixidol|enantyum|dexketoprofen|feldene|piroxicam|brexidol|meloxicam|mobic|arcoxia|etoricoxib|celebrex|celecoxib|froben|flurbiprofen)/,
    paracetamol: /\b(paracetamol|tachipirina|tachidol|efferalgan|co efferalgan|panadol|acetamol|zerinol|tachifludec|actigrip|tachicaf|neo ?nisidina)/
};

const PAIN_TYPES = ['antidolorifico', 'analgesico', 'antinfiammatorio'];

// text: parole scritte dall'utente; meds: parole cercate in nome, categoria e note del farmaco;
// types: categorie terapeutiche adatte
const SYMPTOMS = [
    { id: 'testa', label: 'Mal di testa', text: /\b(testa|cefale|emicrani)/, meds: /\b(testa|cefale|emicrani)/, types: PAIN_TYPES },
    { id: 'febbre', label: 'Febbre', text: /\b(febbr|temperatura alta)/, meds: /\b(febbr|antipiretic)/, types: PAIN_TYPES },
    { id: 'dolori', label: 'Dolori', text: /\b(schiena|denti|dente|muscol|articol|ossa|mestrual|ginocchi|spall|cervical|collo|sciatic)/, meds: /\b(dolor|schiena|muscol|articol|denti|mestrual)/, types: PAIN_TYPES },
    { id: 'gola', label: 'Mal di gola', text: /\b(gola|tonsill|faring|deglut)/, meds: /\b(gola|tonsill|faring|benagol|tantum verde|neo ?borocillina)/, types: PAIN_TYPES },
    { id: 'tosse', label: 'Tosse', text: /\b(toss|catarr)/, meds: /\b(toss|catarr|mucolitic|espettorant|fluimucil|bisolvon|levotuss|grintuss|sedotuss|mucosolvan|fluifort|seki)/, types: [] },
    { id: 'raffreddore', label: 'Raffreddore', text: /\b(raffredd|naso|nasale|sinusit)/, meds: /\b(raffredd|naso|nasal|decongestion|rinit|sinusit|rinazina|vicks|actigrip|tachifludec|zerinol)/, types: [] },
    { id: 'stomaco', label: 'Stomaco', text: /\b(stomaco|gastrit|acidit|reflusso|digest)/, meds: /\b(stomaco|gastrit|acidit|reflusso|digest|gaviscon|maalox|riopan|geffer|pantoprazol|omeprazol|lansoprazol|esomeprazol|rabeprazol)/, types: ['antiacido', 'gastroprotettore'] },
    { id: 'pancia', label: 'Mal di pancia', text: /\b(pancia|addom|colic|crampi)/, meds: /\b(pancia|addom|colic|crampi|spasm|antispas|buscopan)/, types: [] },
    { id: 'nausea', label: 'Nausea', text: /\b(nause|vomit|mal d(i|) ?(mare|auto))/, meds: /\b(nause|vomit|antiemetic|plasil|peridon|biochetasi|xamamina|travelgum)/, types: [] },
    { id: 'diarrea', label: 'Diarrea', text: /\b(diarr|dissenteri)/, meds: /\b(diarr|antidiarr|imodium|loperamid|dissenten|enterogermina|fermenti|probiotic|diosmectal)/, types: [] },
    { id: 'stitichezza', label: 'Stitichezza', text: /\b(stitic|stipsi)/, meds: /\b(stitic|stipsi|lassativ|dulcolax|movicol|macrogol|lattulos|glicerina|guttalax)/, types: [] },
    { id: 'allergia', label: 'Allergia', text: /\b(allerg|prurit|starnut|orticari)/, meds: /\b(allerg|prurit|starnut|orticari|rinit|zirtec|cetirizin|aerius|clarityn|loratadin|xyzal|kestine)/, types: ['antistaminico'] },
    { id: 'insonnia', label: 'Insonnia', text: /\b(insonn|(non|a) (riesco a )?dorm)/, meds: /\b(insonn|per dormire|sonnifer|melatonin|valerian)/, types: [] },
    { id: 'ansia', label: 'Ansia', text: /\b(ansia|ansios|agitazion)/, meds: /\b(ansia|ansiolitic|ansios|agitazion)/, types: [] }
];

// Segnali per cui non si cerca un farmaco ma si chiede aiuto. Nel dubbio l'avviso si mostra.
const EMERGENCIES = [
    { kind: 'crisi', test: /\b(suicid|farla finita|togliermi la vita|(voglio|vorrei) morire|non voglio (piu )?vivere|(ammazzar|uccider)mi|farmi (del )?male)/ },
    { kind: 'farmaci', test: /\b(overdose|sovradosagg|avvelen|intossic)|\b(pres[oaie]|ingerit\w*|ingoiat\w*|bevut\w*)( \w+){0,4} (tropp\w+(?! (fredd|sol|cald|umid))|candeggina|detersiv|tutt[aei] (la scatola|le (pastiglie|pillole|compresse)))|\btropp[eio]( \w+)? (pastigli|pillol|compress|gocce|medicin|farmac)/ },
    { kind: 'urgenza', test: /\b(dolor|mal|male|fitt|peso|oppression|strett|costrizion|bruciore|pression)\w*( \w+){0,3} (petto|torace|cuore)\b|\b(petto|torace)( \w+){0,2} (string|pesa|oppress|fa male|brucia)|\binfart/ },
    { kind: 'urgenza', test: /\b(fatic|difficolt|affann|problem|manca|mancanza)\w*( \w+){0,4} (respir|fiato|aria\b)|\bnon( \w+){0,3} respir(?!\w*( \w+){0,2} naso)|\brespir\w* (male|a fatica)|\bsoffoc|\bdispnea|\bfiato corto|\baffanno\b/ },
    { kind: 'urgenza', test: /\bsven(ut|ir|iment|go)|\b(perso|perde|perdita di|privo di|priva di) (i |la )?(sensi|conoscenza|coscienza)|\bincoscient|\bnon si sveglia/ },
    { kind: 'urgenza', test: /\bictus|\bparalis|\bparalizzat|\b(bocca|viso|faccia) (stort|cadent)|\bnon (riesc\w+|si riesce) (piu )?a (parlare|muover)|\bparl[ao] (male|strano)|\bbraccio sinistro|\b(braccio|gamba)( \w+){0,2} (debole|addormentat|senza forza)/ },
    { kind: 'urgenza', test: /\banafila|\bgonfi\w*( \w+){0,4} (gola|lingua|labbra|viso|faccia|volto)\b|\b(gola|lingua|labbra|viso|faccia|volto)( \w+){0,2} gonfi/ },
    { kind: 'urgenza', test: /\bemorragi|\b(vomit|toss|sput)\w*( \w+){0,2} sangue|\bsangue( \w+){0,2} non si ferma|\bperd\w*( \w+){0,2} (molto|tanto) sangue|\bfeci nere/ },
    { kind: 'urgenza', test: /\bconvulsion|\bcrisi epilettic|\bmal di testa( \w+){0,2} (improvvis|lancinant|fortissim)|\b(collo|nuca) rigid/ }
];

const SEARCH_STOPWORDS = new Set(('sono bene male sento sente molto poco dopo prima oggi ieri pranzo cena mattina sera notte giorno giorni '
    + 'prendere preso presa quando perche alla alle allo della delle dello dalla nella nelle sulla come anche forte forti tanto '
    + 'sempre ancora stare stato stata fatto qualcosa farmaco farmaci medicina compressa compresse gocce volta volte ogni pasti con senza').split(' '));

Object.assign(app, {
    symptom: null, // { profileId, selected: [id], showAnyway, intensity, saved }

    openDoctorAI() {
        const profiles = this.data.profiles;
        this.symptom = {
            // Nel profilo aperto si parla di quella persona; altrimenti si chiede
            profileId: this.currentProfileId || (profiles.length === 1 ? profiles[0].id : null),
            selected: [], showAnyway: false, intensity: '', saved: false
        };
        document.getElementById('symptom-input').value = '';
        this.renderSymptoms();
        this.showModal('modal-doctor-ai');
        document.getElementById('symptom-body').scrollTop = 0;
    },
    getSymptomProfile() {
        return this.data.profiles.find(p => p.id === this.symptom.profileId) || null;
    },
    isPet(profile) {
        return profile.avatar === 'dog' || profile.avatar === 'cat';
    },

    // --- SCELTE DELL'UTENTE ---
    setSymptomProfile(id) {
        this.updateSymptoms({ profileId: id });
    },
    toggleSymptom(id) {
        const selected = this.symptom.selected;
        this.updateSymptoms({ selected: selected.includes(id) ? selected.filter(s => s !== id) : [...selected, id] });
    },
    analyzeSymptoms() {
        document.getElementById('symptom-input').blur(); // chiude la tastiera: copre i risultati
        this.updateSymptoms({});
        if (!document.querySelector('#doctor-results [role="alert"]')) document.getElementById('doctor-results').scrollIntoView({ block: 'start' });
    },
    showSymptomMedsAnyway() {
        this.symptom.showAnyway = true;
        this.renderSymptoms();
    },
    setSymptomIntensity(value) {
        this.symptom.intensity = this.symptom.intensity === value ? '' : value;
        this.renderSymptoms();
    },
    // Cambiato il sintomo o la persona: avvisi e salvataggio ripartono da capo
    updateSymptoms(changes) {
        Object.assign(this.symptom, changes, { showAnyway: false, saved: false });
        this.renderSymptoms();
        // Il pulsante del 112 deve vedersi subito, senza scorrere
        const alert = document.querySelector('#doctor-results [role="alert"]');
        if (alert) alert.scrollIntoView({ block: 'center' });
    },

    // --- RICONOSCIMENTO ---
    // Minuscolo, senza accenti né punteggiatura
    normalizeText(text) {
        return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, ' ').trim();
    },
    // Il testo scritto e i sintomi riconosciuti (toccati o scritti)
    readSymptoms() {
        const raw = document.getElementById('symptom-input').value.trim();
        const text = this.normalizeText(raw);
        // "Non ho febbre" non è un sintomo
        const positive = text.replace(/\b(non ho (piu )?|senza |niente |nessun[ao]? )((la|il|lo|mal di|dolore|dolori) )*\w+/g, ' ');
        let found = SYMPTOMS.filter(s => this.symptom.selected.includes(s.id) || s.text.test(positive));
        // "Dolore" generico conta solo se non si è detto dove
        if (found.length === 0 && /\bdolor/.test(positive)) found = SYMPTOMS.filter(s => s.id === 'dolori');
        return { raw, text, positive, found };
    },
    findEmergency(text) {
        if (this.symptom.selected.includes('petto') || this.symptom.selected.includes('respiro')) return 'urgenza';
        const hit = EMERGENCIES.find(e => e.test.test(text));
        return hit ? hit.kind : null;
    },

    // Le note dell'utente senza le parti che non dicono a cosa serve il farmaco:
    // "Non prendere con antidolorifici", "a stomaco vuoto"
    getUsefulNotes(usage) {
        return String(usage || '').split(/[.;!\n]+/).map(sentence => this.normalizeText(sentence)
            .replace(/\b(non|evitare|evita|mai|senza|attenzione|vietat|controindicat|sconsigliat|tranne|eccetto)\b.*$/, '')
            .replace(/\b(a )?stomaco (pieno|vuoto)\b/g, '')).join(' ');
    },
    getDrugGroup(med) {
        const name = this.normalizeText(med.name);
        const type = this.normalizeText(med.type);
        if (type === 'anticoagulante' || DRUG_NAMES.anticoagulant.test(name)) return 'anticoagulant';
        if (DRUG_NAMES.paracetamol.test(name)) return 'paracetamol';
        if (type === 'antinfiammatorio' || DRUG_NAMES.nsaid.test(name)) return 'nsaid';
        return null;
    },
    // Perché questo farmaco risponde ai sintomi (null = non risponde)
    getSymptomReason(med, found, positive) {
        const group = this.getDrugGroup(med);
        if (group === 'anticoagulant') return null;
        const type = this.normalizeText(med.type);
        const name = this.normalizeText(med.name);
        const notes = this.getUsefulNotes(med.usage);

        for (const s of found) {
            if (type && (s.types.includes(type) || s.meds.test(type))) return `${s.label}: è un ${med.type.trim().toLowerCase()}`;
            // Categoria non compilata: vale il nome, se è tra quelli conosciuti
            if (s.meds.test(name) || (!type && group && s.types === PAIN_TYPES)) return `${s.label}: riconosciuto dal nome`;
            if (s.meds.test(notes)) return `${s.label}: dalle tue note`;
        }
        if (found.length > 0) return null;

        // Sintomo non in elenco: si cercano le parole scritte (senza la vocale finale: "crampo" = "crampi")
        const words = positive.split(' ').filter(w => w.length >= 4 && !SEARCH_STOPWORDS.has(w)).map(w => w.replace(/[aeiou]$/, ''));
        const hay = ` ${name} ${type} ${notes}`;
        const word = words.find(w => hay.includes(' ' + w));
        return word ? 'Trovato nelle tue note o nel nome' : null;
    },

    // Farmaci della persona adatti ai sintomi: [{ med, copies, prn, reason, cautions }]
    findSymptomMeds(profile, found, positive) {
        const today = this.getLocalDateString();
        const current = profile.meds.filter(m => !m.endDate || m.endDate >= today);
        const list = this.uniqueBySharedId(current).map(first => {
            const copies = current.filter(m => m === first || (first.sharedId && m.sharedId === first.sharedId));
            const med = copies.find(m => m.time === 'Al Bisogno') || first;
            return { med, copies, prn: med.time === 'Al Bisogno', reason: this.getSymptomReason(med, found, positive) };
        }).filter(item => item.reason);
        list.forEach(item => {
            item.cautions = this.getSymptomCautions(item, current, found);
            item.takenToday = item.prn && this.wasTakenToday(item.med);
        });
        // Prima quelli senza avvertenze
        const weight = item => item.cautions.length + (item.takenToday ? 1 : 0);
        return list.sort((a, b) => weight(a) - weight(b));
    },
    wasTakenToday(med) {
        const today = this.getLocalDateString();
        return !!(med.history && med.history[today])
            || (med.prnHistory || []).some(ts => this.getLocalDateString(new Date(ts)) === today);
    },
    // Motivi per chiedere prima al medico
    getSymptomCautions({ med, copies, prn }, current, found) {
        const others = current.filter(m => !copies.includes(m) && !this.isSuspended(m));
        const names = list => this.uniqueBySharedId(list).map(m => m.name).join(', ');
        const group = this.getDrugGroup(med);
        const cautions = [];

        if (group === 'nsaid') {
            if (found.some(s => ['stomaco', 'pancia', 'nausea'].includes(s.id))) cautions.push('Può irritare lo stomaco.');
            const blood = others.filter(m => this.getDrugGroup(m) === 'anticoagulant');
            if (blood.length) cautions.push(`Con ${names(blood)} può aumentare il rischio di sanguinamento.`);
            const heart = others.filter(m => this.normalizeText(m.type) === 'cardiovascolare');
            if (heart.length) cautions.push(`Può interferire con la cura per cuore o pressione (${names(heart)}).`);
        }
        if (group) {
            const same = others.filter(m => this.getDrugGroup(m) === group && this.wasTakenToday(m));
            if (same.length) {
                cautions.push(group === 'paracetamol' ? `Oggi è già stato preso ${names(same)}: contiene anch'esso paracetamolo.`
                    : `Oggi è già stato preso ${names(same)}: è dello stesso tipo.`);
            }
        }
        if (prn && copies.some(m => m.time !== 'Al Bisogno')) cautions.push('È già previsto anche a orario fisso.');
        return cautions;
    },

    // --- SCHERMATA ---
    renderSymptoms() {
        const s = this.symptom;
        const profile = this.getSymptomProfile();
        const chip = (active, onclick, content, extra = '') =>
            `<button onclick="${onclick}" aria-pressed="${active}" class="symptom-chip ${active ? 'selected' : ''} ${extra}">${content}</button>`;

        document.getElementById('symptom-people').innerHTML = this.data.profiles.map(p =>
            chip(p.id === s.profileId, `app.setSymptomProfile('${p.id}')`, this.escapeHTML(p.nickname || p.name))).join('');
        document.getElementById('symptom-people-box').classList.toggle('hidden', this.data.profiles.length < 2);

        document.getElementById('symptom-chips').innerHTML = [
            ...SYMPTOMS.map(x => chip(s.selected.includes(x.id), `app.toggleSymptom('${x.id}')`, x.label)),
            chip(s.selected.includes('petto'), "app.toggleSymptom('petto')", '<i class="fa-solid fa-triangle-exclamation"></i> Dolore al petto', 'danger'),
            chip(s.selected.includes('respiro'), "app.toggleSymptom('respiro')", '<i class="fa-solid fa-triangle-exclamation"></i> Fatica a respirare', 'danger')
        ].join('');

        document.getElementById('doctor-results').innerHTML = this.buildSymptomResults(profile);
    },
    symptomMessage(icon, title, text) {
        return `<div class="text-center py-5 text-slate-500"><i class="fa-solid ${icon} text-2xl text-slate-300 mb-2"></i>
            <p class="text-sm font-bold text-slate-600">${title}</p><p class="text-xs mt-1">${text}</p></div>`;
    },
    buildSymptomResults(profile) {
        const read = this.readSymptoms();
        const asked = read.text.length > 0 || this.symptom.selected.length > 0;

        // Prima di tutto, anche se non si è ancora scelta la persona
        const emergency = asked ? this.findEmergency(read.text) : null;
        if (emergency && !this.symptom.showAnyway) return this.buildEmergency(emergency, profile);

        if (this.data.profiles.length === 0) {
            return this.symptomMessage('fa-user-plus', 'Nessun profilo', 'Aggiungi un profilo e i suoi farmaci: qui potrai cercarli per sintomo.');
        }
        if (!profile) return this.symptomMessage('fa-user', 'Chi non sta bene?', 'Scegli la persona qui sopra: vedrai solo i suoi farmaci.');
        if (!asked) return this.symptomMessage('fa-notes-medical', 'Che cosa senti?', 'Tocca uno o più sintomi, oppure scrivilo.');

        const items = this.findSymptomMeds(profile, read.found, read.positive);
        if (read.found.length === 0 && items.length === 0 && this.symptom.selected.length === 0) {
            return this.symptomMessage('fa-circle-question', 'Non ho riconosciuto il sintomo', 'Tocca una delle voci qui sopra o scrivilo con altre parole.')
                + this.buildDoctorContacts(profile, read) + this.buildSymptomDiary(profile);
        }
        return this.buildSymptomMeds(profile, items) + this.buildDoctorContacts(profile, read) + this.buildSymptomDiary(profile);
    },

    buildEmergency(kind, profile) {
        const pet = !!profile && this.isPet(profile) && kind !== 'crisi';
        const TEXT = {
            crisi: ['Parlane subito con qualcuno', 'Se sei in pericolo adesso chiama il 112. Se vuoi parlare con qualcuno che ascolta, puoi chiamare Telefono Amico, tutti i giorni dalle 9 alle 24.'],
            farmaci: ['Chiedi aiuto subito', 'Una dose eccessiva può essere pericolosa anche se per ora ti senti bene. Tieni a portata di mano la confezione.'],
            urgenza: ['Può essere un\'emergenza', 'Questo sintomo può richiedere un intervento immediato. Non aspettare che passi e non cercare un farmaco: chiama il 112.']
        };
        const [title, text] = pet ? ['Chiama subito il veterinario', 'Questo sintomo può richiedere un intervento immediato.'] : TEXT[kind];
        const call = (tel, label, cls) => `<a href="tel:${tel}" class="block w-full py-3 rounded-xl font-bold text-center mt-3 ${cls}"><i class="fa-solid fa-phone mr-2"></i>${label}</a>`;
        return `<div role="alert" class="p-4 rounded-2xl bg-red-50 border-2 border-red-500">
            <p class="font-bold text-red-700 text-base"><i class="fa-solid fa-triangle-exclamation mr-1"></i> ${title}</p>
            <p class="text-sm text-slate-700 mt-1">${text}</p>
            ${pet ? '' : call('112', 'Chiama il 112', 'bg-red-600 text-white shadow-md')}
            ${kind === 'crisi' ? call('0223272327', 'Telefono Amico 02 2327 2327', 'bg-white text-red-700 border border-red-300') : ''}
        </div>`
            + (pet ? this.buildDoctorContacts(profile, this.readSymptoms()) : '')
            + (kind === 'urgenza' ? `<button onclick="app.showSymptomMedsAnyway()" class="w-full py-3 text-xs font-bold text-slate-500 underline">Non è un'emergenza: continua</button>` : '');
    },

    buildSymptomMeds(profile, items) {
        const prn = items.filter(i => i.prn);
        const fixed = items.filter(i => !i.prn);
        const who = this.escapeHTML(profile.nickname || profile.name);
        const title = text => `<p class="text-xs font-bold text-slate-500 uppercase mt-4 mb-2">${text}</p>`;
        let html = '';

        if (this.isPet(profile)) {
            html += this.buildSymptomNotice('Per gli animali chiedi sempre al veterinario: molti farmaci per persone sono tossici per loro.');
        } else if (profile.dob && this.calculateAge(profile.dob) < 14) {
            html += this.buildSymptomNotice('Per i bambini farmaco e dose vanno decisi con il pediatra.');
        }

        if (items.length === 0) {
            html += this.symptomMessage('fa-prescription-bottle-medical', `Nessun farmaco adatto tra quelli di ${who}`, 'Chiedi consiglio al medico o al farmacista.');
            // Senza categoria né note un farmaco non si può riconoscere
            const unknown = this.uniqueBySharedId(profile.meds.filter(m => !(m.type || '').trim() && !(m.usage || '').trim() && !this.getDrugGroup(m)));
            if (unknown.length) {
                html += `<p class="text-xs text-slate-500 text-center">Non so a cosa servono: <b>${this.escapeHTML(unknown.map(m => m.name).join(', '))}</b>. Aggiungi la categoria o una nota nella loro scheda.</p>`;
            }
            return html;
        }
        if (prn.length) html += title(`Farmaci al bisogno di ${who}`) + prn.map(i => this.buildSymptomCard(i)).join('');
        if (fixed.length) {
            html += title('Già nella terapia fissa')
                + `<p class="text-xs text-slate-600 mb-2">Segui gli orari previsti: <b>non prendere dosi in più</b>.</p>`
                + fixed.map(i => this.buildSymptomCard(i)).join('');
        }
        return html;
    },
    buildSymptomNotice(text) {
        return `<p class="p-3 mb-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800"><i class="fa-solid fa-circle-exclamation mr-1"></i> ${this.escapeHTML(text)}</p>`;
    },
    // Ultima assunzione e stato di oggi, in parole
    describeIntake({ med, copies, prn }) {
        if (this.isSuspended(med)) return 'Sospeso';
        if (prn) {
            const last = (med.prnHistory || []).slice().sort().pop();
            if (!last) return 'Mai registrato';
            const d = new Date(last);
            const time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
            const count = med.prnHistory.filter(ts => this.getLocalDateString(new Date(ts)) === this.getLocalDateString()).length;
            return count ? `Oggi ${count} ${count === 1 ? 'volta' : 'volte'}, ultima alle ${time}`
                : `Ultima volta: ${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} alle ${time}`;
        }
        const today = this.getLocalDateString();
        const due = copies.filter(m => this.isScheduledOn(m, today));
        if (due.length === 0) return 'Oggi non previsto';
        return 'Oggi: ' + due.map(m => `${m.time.toLowerCase()} ${this.wasTakenToday(m) ? 'preso' : 'da prendere'}`).join(', ');
    },
    buildSymptomCard(item) {
        const { med, reason, cautions, takenToday } = item;
        const esc = t => this.escapeHTML(t);
        const qty = parseFloat(med.boxQty) || 0;
        const stock = qty > 0 ? `Scorta: ${qty}` : ((parseFloat(med.minQty) || 0) > 0 ? '<span class="font-bold text-red-600">Scorta finita</span>' : '');
        return `<button onclick="app.openSymptomMed('${med.id}')" class="block w-full text-left bg-white border ${cautions.length ? 'border-amber-300' : 'border-slate-200'} p-3 rounded-xl shadow-sm mb-2">
            <span class="flex justify-between items-start gap-2">
                <span class="font-bold text-slate-800 text-sm break-words">${esc(med.name)}</span>
                <i class="fa-solid fa-chevron-right text-slate-300 text-xs mt-1"></i>
            </span>
            <span class="block text-xs text-slate-600 mt-0.5">${[med.dose ? `Dose: ${esc(this.getDoseOn(med, this.getLocalDateString()))}` : '', stock].filter(Boolean).join(' • ')}</span>
            <span class="block text-xs text-slate-600">${esc(this.describeIntake(item))}</span>
            <span class="block text-xs text-teal-700 mt-1"><i class="fa-solid fa-check mr-1"></i>${esc(reason)}</span>
            ${med.usage ? `<span class="block text-xs text-slate-500 italic mt-1 whitespace-pre-line">${esc(med.usage)}</span>` : ''}
            ${takenToday ? '<span class="block mt-2 p-2 rounded-lg bg-slate-100 text-xs text-slate-700"><b>Già preso oggi.</b> Rispetta la dose e gli intervalli prescritti.</span>' : ''}
            ${cautions.length ? `<span class="block mt-2 p-2 rounded-lg bg-amber-50 text-xs text-amber-800"><b>Chiedi prima al medico.</b> ${esc(cautions.join(' '))}</span>` : ''}
        </button>`;
    },
    // Apre il profilo sulla scheda del farmaco e la mette in evidenza
    openSymptomMed(medId) {
        const profile = this.getSymptomProfile();
        const med = profile && profile.meds.find(m => m.id === medId);
        if (!med) return;
        this.closeModal('modal-doctor-ai');
        this.openProfile(profile.id); // apre solo la fascia di quest'ora
        if (!this.expandedSections.includes(med.time)) this.toggleSection(med.time);
        const card = document.querySelector(`#view-medications [data-med-id="${CSS.escape(medId)}"]`);
        if (!card) return;
        card.scrollIntoView({ block: 'center' });
        card.classList.add('due-highlight');
        setTimeout(() => card.classList.remove('due-highlight'), 4000);
    },

    // --- MEDICO ---
    describeSymptoms({ raw, found }) {
        const labels = found.map(s => s.label);
        if (this.symptom.selected.includes('petto')) labels.push('Dolore al petto');
        if (this.symptom.selected.includes('respiro')) labels.push('Fatica a respirare');
        return { labels: labels.join(', '), raw };
    },
    buildDoctorContacts(profile, read) {
        const pet = this.isPet(profile);
        const doctor = profile.doctor || {};
        const tel = n => this.escapeHTML(String(n).replace(/[^0-9+]/g, ''));
        const btn = (href, icon, label, cls) => `<a href="${href}" ${href.startsWith('http') ? 'target="_blank" rel="noopener"' : ''} class="flex-1 min-w-[30%] py-2.5 rounded-xl text-xs font-bold text-center ${cls}"><i class="${icon} mr-1"></i>${label}</a>`;
        const buttons = [];
        if (doctor.phoneMobile) buttons.push(btn(`tel:${tel(doctor.phoneMobile)}`, 'fa-solid fa-phone', 'Cellulare', 'bg-teal-600 text-white'));
        if (doctor.phoneStudio) buttons.push(btn(`tel:${tel(doctor.phoneStudio)}`, 'fa-solid fa-phone', 'Studio', 'bg-teal-600 text-white'));
        if (doctor.phoneWa) {
            const { labels, raw } = this.describeSymptoms(read);
            const what = labels && raw ? `${labels} (${raw})` : (labels || raw);
            const msg = `Buongiorno, scrivo per ${profile.name}.\nSintomi: ${what}${this.symptom.intensity ? `, intensità ${this.symptom.intensity}` : ''}.\nPuò darmi un consiglio?`;
            buttons.push(btn(`https://wa.me/${this.toWhatsAppNumber(doctor.phoneWa)}?text=${encodeURIComponent(msg)}`, 'fa-brands fa-whatsapp', 'WhatsApp', 'bg-green-600 text-white'));
        }
        const title = `${pet ? 'Veterinario' : 'Medico'}${doctor.name ? `: ${this.escapeHTML(doctor.name)}` : ''}`;
        return `<div class="mt-4 p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <p class="text-xs font-bold text-slate-700">${title}</p>
            <p class="text-xs text-slate-500 mb-2">Chiama se non passa, peggiora o torna spesso.</p>
            ${buttons.length ? `<div class="flex flex-wrap gap-2">${buttons.join('')}</div>`
                : `<button onclick="app.addSymptomDoctor()" class="w-full py-2.5 rounded-xl text-xs font-bold bg-white border border-slate-300 text-slate-700"><i class="fa-solid fa-user-doctor mr-1"></i> Aggiungi i suoi contatti</button>`}
        </div>`;
    },
    addSymptomDoctor() {
        this.closeModal('modal-doctor-ai');
        this.openDoctorModal(this.symptom.profileId);
    },

    // --- DIARIO ---
    buildSymptomDiary() {
        const { intensity, saved } = this.symptom;
        const levels = ['lieve', 'media', 'forte'].map(v =>
            `<button onclick="app.setSymptomIntensity('${v}')" ${saved ? 'disabled' : ''} aria-pressed="${intensity === v}" class="symptom-chip flex-1 justify-center ${intensity === v ? 'selected' : ''}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('');
        return `<div class="mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-100">
            <p class="text-xs font-bold text-slate-700">Diario salute</p>
            <p class="text-xs text-slate-500 mb-2">Annota il sintomo: comparirà anche nel report di stampa.</p>
            <div class="flex gap-2 mb-2">${levels}</div>
            <button onclick="app.saveSymptomToDiary()" ${saved ? 'disabled' : ''} class="w-full py-2.5 rounded-xl text-xs font-bold ${saved ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-600 text-white'}">
                <i class="fa-solid ${saved ? 'fa-check' : 'fa-book-medical'} mr-1"></i> ${saved ? 'Salvato nel diario' : 'Salva nel diario'}</button>
        </div>`;
    },
    async saveSymptomToDiary() {
        const profile = this.getSymptomProfile();
        if (!profile || this.symptom.saved) return;
        const { labels, raw } = this.describeSymptoms(this.readSymptoms());
        const entry = {
            id: this.generateId(),
            date: new Date().toISOString(),
            type: 'symptom',
            values: { symptoms: labels || raw, note: labels ? raw : '', intensity: this.symptom.intensity }
        };
        if (!profile.healthLogs) profile.healthLogs = [];
        profile.healthLogs.push(entry);
        this.symptom.saved = true;
        this.renderSymptoms();
        await this.saveData();
    },
    // Sintomi degli ultimi 30 giorni nel report di stampa (il riquadro sparisce se non ce ne sono)
    fillPrintSymptoms(profile) {
        const from = Date.now() - 30 * 86400000;
        const logs = (profile.healthLogs || []).filter(l => l.type === 'symptom' && new Date(l.date) >= from)
            .sort((a, b) => new Date(b.date) - new Date(a.date));
        document.getElementById('print-symptoms').classList.toggle('hidden', logs.length === 0);
        document.getElementById('print-symptoms-list').innerHTML = logs.map(l => {
            const { symptoms, note, intensity } = l.values;
            const when = new Date(l.date).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            return `<tr class="border-b border-slate-100"><td class="py-2 pr-2 text-xs text-slate-500 w-1/4">${when}</td>
                <td class="py-2 pr-2"><b>${this.escapeHTML(symptoms)}</b>${note ? `<div class="text-xs text-slate-500">${this.escapeHTML(note)}</div>` : ''}</td>
                <td class="py-2 text-xs text-right">${intensity ? `Intensità ${this.escapeHTML(intensity)}` : ''}</td></tr>`;
        }).join('');
    }
});
