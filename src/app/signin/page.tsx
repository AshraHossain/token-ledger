import { redirect } from 'next/navigation';
import { auth, signIn } from '../../auth';
import { isDevAuthEnabled } from '../../auth-providers';

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect('/');

  const showDevSignIn = isDevAuthEnabled(process.env.NODE_ENV);

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Sign in</h1>

      <form
        action={async () => {
          'use server';
          await signIn('github', { redirectTo: '/' });
        }}
      >
        <button type="submit" className="w-full rounded bg-black px-3 py-2 text-white">
          Continue with GitHub
        </button>
      </form>

      {showDevSignIn && (
        <>
          <div className="border-t pt-6">
            <form
              action={async (formData: FormData) => {
                'use server';
                await signIn('dev', {
                  email: String(formData.get('email')),
                  redirectTo: '/',
                });
              }}
              className="flex flex-col gap-3"
            >
              <input
                name="email"
                type="email"
                required
                placeholder="you@example.com"
                className="rounded border border-neutral-300 px-3 py-2"
              />
              <button
                type="submit"
                className="rounded border border-neutral-300 px-3 py-2 text-neutral-800"
              >
                Development sign-in
              </button>
            </form>
            <p className="mt-2 text-sm text-neutral-500">
              Development only. Any email creates or resumes an account.
            </p>
          </div>
        </>
      )}
    </main>
  );
}
