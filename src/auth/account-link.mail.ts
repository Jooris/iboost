import type { Actor } from './actor.js';

type Kind = 'invitation' | 'reset';

const TEXTS: Record<Actor['locale'], Record<Kind, { subject: string; body: (name: string, url: string) => string }>> = {
  nl: {
    invitation: {
      subject: 'Uw account bij ImmoBoost',
      body: (n, u) => `Beste ${n},\n\nEr is een account voor u aangemaakt. Kies uw wachtwoord via deze link:\n${u}`,
    },
    reset: {
      subject: 'Uw wachtwoord opnieuw instellen',
      body: (n, u) => `Beste ${n},\n\nKies een nieuw wachtwoord via deze link:\n${u}\n\nHebt u dit niet gevraagd? Dan mag u deze mail negeren.`,
    },
  },
  fr: {
    invitation: {
      subject: 'Votre compte ImmoBoost',
      body: (n, u) => `Bonjour ${n},\n\nUn compte a été créé pour vous. Choisissez votre mot de passe via ce lien :\n${u}`,
    },
    reset: {
      subject: 'Réinitialiser votre mot de passe',
      body: (n, u) => `Bonjour ${n},\n\nChoisissez un nouveau mot de passe via ce lien :\n${u}\n\nVous n'avez rien demandé ? Ignorez ce message.`,
    },
  },
  en: {
    invitation: {
      subject: 'Your ImmoBoost account',
      body: (n, u) => `Dear ${n},\n\nAn account has been created for you. Choose your password with this link:\n${u}`,
    },
    reset: {
      subject: 'Reset your password',
      body: (n, u) => `Dear ${n},\n\nChoose a new password with this link:\n${u}\n\nDidn't ask for this? You can ignore this email.`,
    },
  },
};

export function accountLinkMail(kind: Kind, locale: Actor['locale'], firstName: string, url: string) {
  const t = TEXTS[locale][kind];
  return { subject: t.subject, text: t.body(firstName, url) };
}
