export default function Loading() {
  return (
    <>
      <header className="nav nav--simple">
        <div className="nav__inner">
          <span className="nav__back">&nbsp;</span>
          <span className="nav__brand">Flyers</span>
          <span />
        </div>
        <div className="progress is-on" aria-hidden="true" />
      </header>
      <main className="detail" aria-busy="true">
        <div className="detail__grid">
          <div className="detail__media skeleton" />
          <div className="detail__info">
            <span className="skeleton skeleton--line skeleton--short" />
            <span className="skeleton skeleton--title" />
            <span className="skeleton skeleton--line skeleton--short" />
            <span className="skeleton skeleton--price" />
          </div>
        </div>
      </main>
    </>
  );
}
