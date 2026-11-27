import BirthdayWish from '@/components/birthday-wish/BirthdayWish';

/* ============================================================
   Edit these. Everything personal lives here.
   ============================================================ */
const WISH = {
  name: '[Person name]',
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
