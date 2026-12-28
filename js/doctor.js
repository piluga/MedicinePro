// MedicinePro - doctor.js
// Medico di famiglia: contatti, orari, indirizzo

Object.assign(app, {
    // --- GESTIONE MEDICO DI FAMIGLIA (Aggiornato con Giorni Mattina/Pom) ---

    openDoctorModal(profileId) {
        this.doctorProfileId = profileId; // non currentProfileId: si è ancora nella home
        const profile = this.data.profiles.find(p => p.id === profileId);
        if (!profile) return;

        // Resetta campi
        document.getElementById('doc-profile-name').textContent = `PROFILO: ${profile.name}`;
        document.getElementById('doc-name').value = '';
        document.getElementById('doc-phone-studio').value = '';
        document.getElementById('doc-phone-mobile').value = '';
        document.getElementById('doc-phone-wa').value = '';
        document.getElementById('doc-phone-emergency').value = '';

        // Reset Orari (4 campi)
        document.getElementById('doc-days-am').value = '';
        document.getElementById('doc-hours-am').value = '';
        document.getElementById('doc-days-pm').value = '';
        document.getElementById('doc-hours-pm').value = '';

        document.getElementById('doc-address').value = '';

        // Nascondi pulsanti azioni
        document.getElementById('doc-actions').classList.add('hidden');
        document.getElementById('btn-map-doc').classList.add('hidden');

        if (profile.doctor) {
            document.getElementById('doc-name').value = profile.doctor.name || '';
            document.getElementById('doc-phone-studio').value = profile.doctor.phoneStudio || '';
            document.getElementById('doc-phone-mobile').value = profile.doctor.phoneMobile || '';
            document.getElementById('doc-phone-wa').value = profile.doctor.phoneWa || '';

            // Load Orari
            document.getElementById('doc-days-am').value = profile.doctor.daysAm || ''; // NUOVO
            document.getElementById('doc-hours-am').value = profile.doctor.hoursAm || '';
            document.getElementById('doc-days-pm').value = profile.doctor.daysPm || ''; // NUOVO
            document.getElementById('doc-hours-pm').value = profile.doctor.hoursPm || '';
            document.getElementById('doc-address').value = profile.doctor.address || '';
            document.getElementById('doc-phone-emergency').value = profile.doctor.phoneEmergency || '';

            // --- Logica Pulsanti Azione ---
            let hasMainActions = false;

            const btnCall = document.getElementById('btn-call-doc');
            if (profile.doctor.phoneStudio) {
                btnCall.classList.remove('opacity-40', 'pointer-events-none');
                btnCall.href = `tel:${profile.doctor.phoneStudio}`;
                hasMainActions = true;
            } else {
                btnCall.classList.add('opacity-40', 'pointer-events-none');
            }

            const btnMobile = document.getElementById('btn-call-mobile');
            if (profile.doctor.phoneMobile) {
                btnMobile.classList.remove('opacity-40', 'pointer-events-none');
                btnMobile.href = `tel:${profile.doctor.phoneMobile}`;
                hasMainActions = true;
            } else {
                btnMobile.classList.add('opacity-40', 'pointer-events-none');
            }

            const btnWa = document.getElementById('btn-wa-doc');
            if (profile.doctor.phoneWa) {
                btnWa.classList.remove('opacity-40', 'pointer-events-none');
                btnWa.href = `https://wa.me/${this.toWhatsAppNumber(profile.doctor.phoneWa)}`;
                hasMainActions = true;
            } else {
                btnWa.classList.add('opacity-40', 'pointer-events-none');
            }

            if (hasMainActions) {
                document.getElementById('doc-actions').classList.remove('hidden');
            }

            const btnMap = document.getElementById('btn-map-doc');
            if (profile.doctor.address) {
                btnMap.classList.remove('hidden');
                const encodedAddr = encodeURIComponent(profile.doctor.address);
                btnMap.href = `https://www.google.com/maps/search/?api=1&query=${encodedAddr}`;
            }
        }

        this.showModal('modal-doctor');
    },
    saveDoctorInfo() {
        const profile = this.data.profiles.find(p => p.id === this.doctorProfileId);
        if (!profile) return;

        const name = document.getElementById('doc-name').value.trim();
        const phoneStudio = document.getElementById('doc-phone-studio').value.trim();
        const phoneMobile = document.getElementById('doc-phone-mobile').value.trim();
        const phoneWa = document.getElementById('doc-phone-wa').value.trim();
        const phoneEmergency = document.getElementById('doc-phone-emergency').value.trim();

        // Campi Orario
        const daysAm = document.getElementById('doc-days-am').value.trim();
        const hoursAm = document.getElementById('doc-hours-am').value.trim();
        const daysPm = document.getElementById('doc-days-pm').value.trim();
        const hoursPm = document.getElementById('doc-hours-pm').value.trim();

        const address = document.getElementById('doc-address').value.trim();

        profile.doctor = {
            name,
            phoneStudio,
            phoneMobile,
            phoneWa,
            daysAm,  // SALVA GIORNI MATTINA
            hoursAm,
            phoneEmergency,
            daysPm,  // SALVA GIORNI POMERIGGIO
            hoursPm,
            address
        };

        this.saveData();
        this.renderProfiles();
        this.closeModal('modal-doctor');

        if (name) {
            this.showAlert("Salvato", "Scheda medico aggiornata.");
        }
    }
});
