import { redirect } from 'next/navigation';
import { auth, signIn } from '../../auth';

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect('/');

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Sign in</h1>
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
        <button type="submit" className="rounded bg-black px-3 py-2 text-white">
          Continue
        </button>
      </form>
      <p className="text-sm text-neutral-500">
        Development sign-in. Any email creates or resumes an account.
      </p>
    </main>
  );
}
