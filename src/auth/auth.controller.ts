import { Body, Controller, Get, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { CurrentUser, PasswordResetService, Public, SignInService } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Throttle } from '@nestjs/throttler';
import type { Actor } from './actor.js';
import {
  forgotPasswordSchema,
  setPasswordSchema,
  signInSchema,
  type ForgotPassword,
  type SetPassword,
  type SignIn,
} from './auth.schemas.js';
import { CredentialsService } from './credentials.service.js';

/** Per IP: 10 attempts a minute on routes that check secrets or send mail. */
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly signInService: SignInService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  @Public()
  @Throttle(STRICT)
  @Post('sign-in')
  @HttpCode(200)
  async signIn(@Body({ schema: signInSchema }) body: SignIn): Promise<Actor> {
    const user = await this.credentials.verify(body.email, body.password);
    if (!user) throw new UnauthorizedException('Invalid email or password');
    await this.signInService.signIn(user.id, { method: 'password' }); // sets the session cookie
    return user;
  }

  @Can.Anyone()
  @Post('sign-out')
  @HttpCode(204)
  async signOut(): Promise<void> {
    await this.signInService.signOut();
  }

  @Can.Anyone()
  @Get('me')
  me(@CurrentUser() user: Actor): Actor {
    return user;
  }

  /** Always 202, whether or not the address has an account. */
  @Public()
  @Throttle(STRICT)
  @Post('password/forgot')
  @HttpCode(202)
  forgotPassword(@Body({ schema: forgotPasswordSchema }) body: ForgotPassword): void {
    this.passwordReset.request(body.email);
  }

  /** Sets the password from an invitation or reset link, and signs in. */
  @Public()
  @Throttle(STRICT)
  @Post('password/set')
  @HttpCode(204)
  async setPassword(@Body({ schema: setPasswordSchema }) body: SetPassword): Promise<void> {
    const result = await this.passwordReset.reset(body.token, body.password, { signIn: true });
    if (!result) throw new UnauthorizedException('This link is invalid or has expired');
  }
}
