/** "tel:" wants the number without spaces or punctuation (a leading + stays). */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
