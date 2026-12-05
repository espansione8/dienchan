# Todo

### Summary - General (T-1..T-23)
Portale SvelteKit 5 (DaisyUI, Tailwind, MongoDB, Stripe, mailer, pdfmake): membership, albo, corsi/eventi con certificati, shop con ordini/sconti, aree user/riflessologo/formatore/admin, builder PDF condiviso $lib/tools/trainingPdf. Rinnovi: tessera e assicurazione sommano un anno alla scadenza se ancora valida, altrimenti 12 mesi dal pagamento (carta: handler; bonifico: order-table pending→done con claim atomico); prima adesione assicurativa inattiva fino al modulo firmato; il piano praticante include la tessera. Corsi ricorrenti CQ112QCNK/F82B3JBZT sempre in vetrina, re-iniettati dal filtro mese; course-detail salta listSubscribers/courseJoined e manda la mail a new-order-12massaggi. Le email ordine mostrano nome/cognome/telefono del riflessologo titolare (lookup in new-order). Chi manca di data di nascita o codice fiscale vede un promemoria chiudibile (torna al reload), salvato solo sul proprio utente via endpoint sessione con validazione server.

### Summary - T-22
Diff T-14/T-21 isolato in plan/t14-t21-modal-merge.patch (10 file, applica pulito su HEAD) e test Playwright (3 test, reset per test) su focus iniziale anche da caricamento diretto e reload di /profile-area (navigation type navigate/reload verificato), trap, ESC, save e rifiuti API 401/400, passato su DB scratch. Nessun commit; restano fuori le modifiche non correlate.

### Summary - T-23
Nessun nuovo errore: 67 errori/91 warning come baseline. Order-table rinnova la tessera solo se il carrello ha la voce membership; course-detail/membership-new/user-table validano la data di nascita con isRealBirthdate condiviso in $lib/server/validation. Il modale post-login ora si chiude con Chiudi e torna al reload; test E2E aggiornato e passato 4/4 su scratch mongod (BASE_URL=localhost).


### Summary - T-24
Carta (corso con tessera) verificata sul webhook reale: courseHandler applica un solo anno (socio scaduto e ospite nuovo, dove il default non viene sommato), order-table non può riapplicarlo perché l'ordine carta non è `membershipDeferred`; il replay è idempotente. Order-table ora clamma `membershipApplied` atomicamente prima di scrivere l'anno (rilascio se l'update utente fallisce): due conferme simultanee dello stesso bonifico danno un solo anno (socio scaduto e attivo). Check 67/91 = baseline. Nessun commit; il working tree contiene ancora T-14..T-23.

Prova profiler T-24: due conferme simultanee → 2 letture della membership, 2 claim (uno `nMatched: 1`, uno `nMatched: 0`), 1 sola scrittura utente, un anno solo (2025-01-10 → 2027-12-04); 8/8, log `plan/t24-claim-proof.log`.

T-23 lato "prima" misurato: build pre-T-23 in temp (baseline mirror + T-24 rimosso), `TEST=true`, 4174 + Mongo 27119; guard probe 2 FAIL/16 PASS — A scaduto senza riga flip status true, expiry 2025-01-10 invariata, marker true (bug); B +1 anno; C invariato. Log `plan/t23-guard-before.log`.
