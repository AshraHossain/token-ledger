import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';
import { findOrCreateUser } from './lib/user';

const credentialsSchema = z.object({ email: z.string().email() });

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt' },
  providers: [
    Credentials({
      id: 'dev',
      name: 'Development sign-in',
      credentials: { email: { label: 'Email', type: 'email' } },
      async authorize(raw) {
        if (process.env.NODE_ENV === 'production') {
          throw new Error('The development credentials provider is disabled in production');
        }

        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) {
          return null;
        }

        const user = await findOrCreateUser(parsed.data.email);
        return { id: user.id, email: user.email };
      },
    }),
  ],
  callbacks: {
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
