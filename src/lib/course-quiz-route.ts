export function courseQuizSlug(pathname:string):string|null {
 return pathname.match(/^\/impulse\/quiz\/([A-Za-z0-9_-]{20,64})\/?$/)?.[1]??null;
}
export const guestCourseSlug='Suv56evkY6a-RTEthQVdN-vZ';

export const mdtFinalSlug = 'mdt-i-final-micro-and-para';
export const mdtFinalOpensAt = Date.parse('2027-01-01T20:55:00+02:00');

export const isMdtSharePath = (slug: string) => /^mdt-share-[A-Za-z0-9_-]{32}$/.test(slug);
