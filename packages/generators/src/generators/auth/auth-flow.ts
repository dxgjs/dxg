/**
 * @dxgjs/auth-flow — Main auth setup flow orchestrator.
 *
 * Mirrors prisma-flow.ts pattern for dxg add db.
 * Orchestrates: detect → inspect → prompt → plan → execute → verify → summarize
 */

import type { GeneratorContext } from '../../types';
import { UnifiedPrompts, type PromptDefinition, promptOptionalMultiselect } from '@dxgjs/terminal';
import type { AuthAnswers } from './index';
import {
  DEFAULT_OAUTH_PROVIDERS,
  emailProviderPresets,
  DEFAULT_EMAIL_PROVIDER,
  AUTH_CONFIG_PATH,
  AUTH_CLIENT_PATH,
  EMAIL_DIR,
} from './auth-meta';
import { validateRelativeTsPath, validateRelativeDirPath } from './validation';

/**
 * Interactive prompting for auth configuration.
 * Returns AuthAnswers with all user choices (9 prompts + 2 optional multiselects with gates).
 * Uses UnifiedPrompts which throws on cancel (never calls process.exit).
 */
export async function promptAuthAnswers(ctx: GeneratorContext): Promise<AuthAnswers> {
  // Existing auth state is surfaced in the summary, not before the prompts.

  // Define all prompts using UnifiedPrompts PromptDefinition format
  // Optional multiselects (socialProviders, plugins) are handled separately via promptOptionalMultiselect
  const definitions: PromptDefinition[] = [
    // 1. Enable Email & Password (confirm)
    {
      type: 'confirm',
      name: 'enableEmailPassword',
      message: 'Would you like to enable email & password authentication?',
      initialValue: true,
    },
    // 2. Email Provider (select)
    {
      type: 'select',
      name: 'emailProvider',
      message: 'Which email provider preset would you like to use?',
      initialValue: DEFAULT_EMAIL_PROVIDER,
      options: emailProviderPresets.map(p => ({
        label: p.displayName,
        value: p.key,
        hint: p.hint,
      })),
    },
    // 3. Next.js Middleware & Route Scanner (confirm)
    {
      type: 'confirm',
      name: 'addMiddleware',
      message: 'Would you like to add Next.js middleware & route scanner?',
      initialValue: true,
    },
    // 4. Server Auth Instance Path (text)
    {
      type: 'text',
      name: 'authHelperPath',
      message: 'Where should the Better Auth server instance be created?',
      initialValue: AUTH_CONFIG_PATH,
      placeholder: (() => {
        const ws = ctx?.awareness?.workspaceRoot;
        return ws ? `${ws}/${AUTH_CONFIG_PATH}` : AUTH_CONFIG_PATH;
      })(),
      validate: validateRelativeTsPath,
    },
    // 5. Client Auth Instance Path (text)
    {
      type: 'text',
      name: 'authClientPath',
      message: 'Where should the Better Auth React client be created?',
      initialValue: AUTH_CLIENT_PATH,
      placeholder: (() => {
        const ws = ctx?.awareness?.workspaceRoot;
        return ws ? `${ws}/${AUTH_CLIENT_PATH}` : AUTH_CLIENT_PATH;
      })(),
      validate: validateRelativeTsPath,
    },
    // 6. Email Templates Directory (text)
    {
      type: 'text',
      name: 'emailDir',
      message: 'Where should the email templates & senders be created?',
      initialValue: EMAIL_DIR,
      placeholder: (() => {
        const ws = ctx?.awareness?.workspaceRoot;
        return ws ? `${ws}/${EMAIL_DIR}` : EMAIL_DIR;
      })(),
      validate: validateRelativeDirPath,
    },
    // 7. Auth Scripts (select)
    {
      type: 'select',
      name: 'authScripts',
      message: 'How would you like to configure auth scripts?',
      initialValue: 'recommended',
      options: [
        { label: 'Recommended', value: 'recommended' },
        { label: 'Customize', value: 'customize' },
        { label: 'Skip', value: 'skip' },
      ],
    },
    // 8. Install AI Agent Skills (confirm)
    {
      type: 'confirm',
      name: 'installAuthSkills',
      message: 'Would you like to install Better Auth agent skills & docs?',
      initialValue: false,
    },
  ];

  // Use UnifiedPrompts to ask all questions at once
  // It handles cancellation by throwing (never calls process.exit)
  const answers = await UnifiedPrompts.ask(definitions, ctx);

  // 9. Social OAuth Providers (optional multiselect with gate)
  const socialProviders = await promptOptionalMultiselect(
    {
      gateMessage: 'Would you like to configure social OAuth providers?',
      message: 'Which social OAuth providers would you like to configure?',
      options: [
        {
          value: 'github',
          label: 'GitHub',
          hint: 'Adds GITHUB_CLIENT_ID & SECRET to .env',
        },
        {
          value: 'google',
          label: 'Google',
          hint: 'Adds GOOGLE_CLIENT_ID & SECRET to .env',
        },
        {
          value: 'discord',
          label: 'Discord',
          hint: 'Adds DISCORD_CLIENT_ID & SECRET to .env',
        },
        {
          value: 'microsoft',
          label: 'Microsoft',
          hint: 'Adds MICROSOFT_CLIENT_ID & SECRET to .env',
        },
        {
          value: 'apple',
          label: 'Apple',
          hint: 'Adds APPLE_CLIENT_ID & SECRET to .env',
        },
        {
          value: 'gitlab',
          label: 'GitLab',
          hint: 'Adds GITLAB_CLIENT_ID & SECRET to .env',
        },
        {
          value: 'twitter',
          label: 'X (Twitter)',
          hint: 'Adds TWITTER_CLIENT_ID & SECRET to .env',
        },
      ],
      initialValues: DEFAULT_OAUTH_PROVIDERS,
    },
    ctx
  );

  // 10. Better Auth Plugins (optional multiselect with gate)
  const plugins = await promptOptionalMultiselect(
    {
      gateMessage: 'Would you like to enable Better Auth plugins?',
      message: 'Which Better Auth plugins would you like to enable?',
      options: [
        {
          value: 'twoFactor',
          label: 'Two-Factor (2FA)',
          hint: 'TOTP + Email OTP & backup codes',
        },
        {
          value: 'organization',
          label: 'Organizations',
          hint: 'Multi-tenant teams, roles & invites',
        },
        {
          value: 'multiSession',
          label: 'Multi-Session',
          hint: 'Switch between multiple active accounts',
        },
        {
          value: 'lastLoginMethod',
          label: 'Last Login Method',
          hint: "Remember user's last sign-in provider",
        },
        {
          value: 'magicLink',
          label: 'Magic Link',
          hint: 'Passwordless email sign-in',
        },
        {
          value: 'passkey',
          label: 'Passkeys',
          hint: 'WebAuthn / biometric authentication',
        },
        {
          value: 'admin',
          label: 'Admin',
          hint: 'User management, banning & impersonation',
        },
      ],
      initialValues: ['twoFactor', 'lastLoginMethod'],
    },
    ctx
  );

  // Handle conditional email verification prompt (only if enableEmailPassword is true)
  let enableEmailVerificationResult = true;
  if (answers.enableEmailPassword) {
    enableEmailVerificationResult = await UnifiedPrompts.confirm(
      'Would you like to enable email verification flows?',
      true
    );
  }

  return {
    enableEmailPassword: answers.enableEmailPassword as boolean,
    enableEmailVerification: enableEmailVerificationResult as boolean,
    socialProviders,
    plugins,
    emailProvider: answers.emailProvider as string,
    addMiddleware: answers.addMiddleware as boolean,
    authHelperPath: answers.authHelperPath as string,
    authClientPath: answers.authClientPath as string,
    emailDir: answers.emailDir as string,
    authScripts: answers.authScripts as 'recommended' | 'customize' | 'skip',
    installAuthSkills: answers.installAuthSkills as boolean,
  };
}
