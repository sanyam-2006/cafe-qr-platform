import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center p-6 text-center">
      <h1 className="text-2xl font-extrabold text-stone-900">Page Not Found</h1>
      <p className="mt-2 text-sm text-stone-500">
        The café page or table QR you requested could not be found.
      </p>
      <Link
        href="/"
        className="mt-5 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-bold text-white"
      >
        Go to Platform Home
      </Link>
    </main>
  );
}
