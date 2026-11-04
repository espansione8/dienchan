# Todo

### Summary - General (T-1..T-10)
Portale SvelteKit 5 (DaisyUI/Tailwind, MongoDB, Stripe, nodemailer, pdfmake): membership, albo, corsi/eventi con certificati, shop con ordini/sconti, aree user/riflessologo/formatore/admin, più il builder PDF condiviso $lib/tools/trainingPdf. Rinnovi: tessera e assicurazione sommano un anno alla scadenza se ancora valida, altrimenti 12 mesi dal pagamento (carta: membershipHandler/insuranceHandler, bonifico: order-table pending→done); la prima adesione assicurativa resta inattiva fino al modulo firmato. Corsi ricorrenti CQ112QCNK e F82B3JBZT sempre in vetrina ($or prodId) e re-iniettati dal filtro mese; course-detail salta listSubscribers/courseJoined e manda la mail a new-order-12massaggi, che brancha sul prodId (F82B3JBZT = 15 di ogni mese, Zoom dedicato; CQ112QCNK = template byte-identico). Le email ordine mostrano nome/cognome/telefono del riflessologo titolare (lookup non bloccante in new-order).

### Summary - T-9
Card «Socio praticante»: ospite o senza tessera → modale 225 € (quota + assicurazione); tessera attiva → link e guardia server verso /insurance-new (200 €); scaduta → stesso modale, rinnovo 12 mesi. La conferma bonifico in order-table rinnova anche gli ordini insurance con voce membership. Vedi plan/NOTES.md T-9.

### Summary - T-10
Chi ha già l'assicurazione vede la card di acquisto come un socio non assicurato, con bottone «Rinnova Ora», nuova scadenza calcolata (+1 anno dalla scadenza, o da oggi se già passata) e riepilogo del rinnovo. Il pagamento confermato (carta: insuranceHandler, bonifico: order-table) somma un anno alla copertura esistente; la prima adesione resta in attesa del modulo firmato. Vedi plan/NOTES.md T-10.
