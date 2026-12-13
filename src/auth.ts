import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import GitHub from 'next-auth/providers/github';
import { z } from 'zod';
import { isDevAuthEnabled, providerIdsFor, syncGitHubUser } from './auth-providers';
import { findOrCreateUser } from './lib/user';

const credentialsSchema = z.object({ email: z.string().email() });

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt' },
  providers: (() => {
    const enabled = providerIdsFor(process.env.NODE_ENV);
    const list = [];

    if (enabled.includes('github')) {
      list.push(
        GitHub({
          clientId: process.env.AUTH_GITHUB_ID,
          clientSecret: process.env.AUTH_GITHUB_SECRET,
        }),
      );
    }

    if (enabled.includes('dev')) {
      list.push(
        Credentials({
          id: 'dev',
          name: 'Development sign-in',
          credentials: { email: { label: 'Email', type: 'email' } },
          async authorize(raw) {
            if (!isDevAuthEnabled(process.env.NODE_ENV)) {
              throw new Error('The development credentials provider is disabled outside development');
            }

            const parsed = credentialsSchema.safeParse(raw);
            if (!parsed.success) {
              return null;
            }

            const user = await findOrCreateUser(parsed.data.email);
            return { id: user.id, email: user.email };
          },
        }),
      );
    }

    return list;
  })(),
  callbacks: {
    async signIn({ user, account }) {
      return syncGitHubUser(user, account?.provider, findOrCreateUser);
    },
    jwt({ token, user }) {
      if (user?.id) {
        token.userId = user.id;
      }
      return token;
    },
    session({ session, token }) {
      if (typeof token.userId === 'string') {
        session.user.id = token.userId;
      }
      return session;
    },
  },
});
