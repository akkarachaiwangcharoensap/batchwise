import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <header className="nav nav--simple">
        <div className="nav__inner">
          <span />
          <span className="nav__brand">Flyers</span>
          <span />
        </div>
      </header>
      <main className="detail">
        <div className="state">
          <h2>We couldn’t find that item</h2>
          <p>It may have been removed when its flyer was refreshed.</p>
          <Link href="/" className="btn btn--primary">
            See this week’s items
          </Link>
        </div>
      </main>
    </>
  );
}
