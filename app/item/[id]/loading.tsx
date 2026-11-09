export default function Loading() {
  return (
    <>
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
