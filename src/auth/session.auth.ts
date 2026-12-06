import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, SessionCookieProvider, type SessionRecord } from '@nestjs/authentication';
import type { Actor } from './actor.js';

/** Signs requests in from the session cookie. The store joins the active user into the session read. */
@Injectable()
export class SessionAuth extends SessionCookieProvider<Actor> {
  constructor(registry: AuthenticationRegistry) {
    super();
    registry.registerProvider(this);
  }

  protected validate(session: SessionRecord): Actor | null {
    // No user: deleted or deactivated, which ends the session.
    return session.extra?.user ?? null;
  }
}
