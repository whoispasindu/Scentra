import type { Index } from "../data";
import WarehousePicker from "../components/WarehousePicker";
import { activeProfileId, chooseProfile, type Profile } from "../lib/profiles";
import { href, type PageId } from "../route";

export default function StartPage({
  index,
  saved,
  go,
}: {
  index: Index;
  saved: Profile[];
  go: (page: PageId) => void;
}) {
  return (
    <main className="main">
      <section className="card home-picker" aria-labelledby="start-title" data-tip="start-pick">
        <div>
          <h1 id="start-title" className="start-title">
            Which warehouse today?
          </h1>
          <p className="sub" style={{ margin: "4px 0 0" }}>
            Open one to add the day's sales and get tonight's moves.
          </p>
        </div>
        <WarehousePicker
          profiles={saved}
          activeId={activeProfileId()}
          base={index.warehouse}
          onOpen={(id) => {
            chooseProfile(id);
            go("warehouse");
          }}
          onAdd={() => go("run")}
        />
      </section>
      <p className="start-about">
        New to Scentra?{" "}
        <a
          href={href({ tab: "about", day: null })}
          data-tip="start-about"
          onClick={(event) => {
            event.preventDefault();
            go("about");
          }}
        >
          See what it does and how it works →
        </a>
      </p>
    </main>
  );
}
