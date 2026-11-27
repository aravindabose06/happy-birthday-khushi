import BirthdayWish from '@/components/birthday-wish/BirthdayWish';

/* ============================================================
   Edit these. Everything personal lives here.
   The name comes from .env (BIRTHDAY_NAME); the rest is right here.
   ============================================================ */
const WISH = {
  // Read on the server when the page is built, so .env never reaches the browser as a file.
  name: process.env.BIRTHDAY_NAME?.trim() || 'Khushi',
  greeting: 'Wish you a very happy birthday',
  message: 'May the year ahead bring you good news, new opportunities, and joy :)',
  taps: 7, // taps before the name appears
};

export default function Page() {
  return (
    <main>
      <BirthdayWish
        name={WISH.name}
        greeting={WISH.greeting}
        message={WISH.message}
        taps={WISH.taps}
      />
    </main>
  );
}
