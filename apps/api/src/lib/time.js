export const iso = (d) => new Date(d).toISOString();
export const addMinutes = (d, m) => new Date(new Date(d).getTime() + m * 60_000);
export const addHours = (d, h) => addMinutes(d, h * 60);
export const addDays = (d, n) => addMinutes(d, n * 1440);
