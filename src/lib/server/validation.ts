// src/lib/server/validation.ts

// Data di nascita (YYYY-MM-DD, il formato di un <input type="date">): deve essere una data
// reale, dal 1900 a oggi. Le route guest di membership-new / course-detail la ricevono dal
// client, quindi il controllo deve essere lo stesso dell'endpoint del modale obbligatorio:
// un POST manomesso non deve poter salvare `not-a-date` e chiudere per sempre il promemoria.
export const isRealBirthdate = (value: string) => {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		year >= 1900 &&
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day &&
		date.getTime() <= Date.now()
	);
};
