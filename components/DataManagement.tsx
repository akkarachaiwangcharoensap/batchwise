"use client";
import PageHeader from "./ui/PageHeader";
import Icon from "./ui/Icon";
import Button from "./ui/Button";
import Link from "next/link";
import DataPanel from "./DataPanel";
import FlyerRefresh from "./FlyerRefresh";
import StatscanRefresh from "./StatscanRefresh";
import WeeklyAnalysis from "./WeeklyAnalysis";
import { useDatasetRefresh } from "./useDatasetRefresh";
import { useBrowseContext } from "./useBrowseContext";
import { useEffect, useState } from "react";

const tabs = [
  { id: "update", label: "Fetch Flyers", icon: "refresh" },
  { id: "analysis", label: "Offer Analysis", icon: "check" },
  { id: "storage", label: "Stored data", icon: "database" },
  { id: "sources", label: "Sources & tools", icon: "settings" },
] as const;
type Tab = (typeof tabs)[number]["id"];
const dataTab = (value?: string | null): Tab =>
  value === "storage" || value === "sources" || value === "analysis"
    ? value
    : "update";

export default function DataManagement({
  browseFrom,
  initialTab,
}: {
  browseFrom?: string;
  initialTab?: string;
}) {
  const control = useDatasetRefresh();
  const [browseTo] = useBrowseContext(browseFrom);
  const [active, setActive] = useState<Tab>(dataTab(initialTab));
  const [analysisActive, setAnalysisActive] = useState(false);
  useEffect(() => {
    function readLocation() {
      // Keep existing links to page sections working after introducing tabs.
      const hash = window.location.hash;
      setActive(
        hash === "#weekly-analysis-title" || hash === "#analysis"
          ? "analysis"
          : hash === "#stored-data"
            ? "storage"
            : hash === "#sources"
              ? "sources"
              : hash === "#update"
                ? "update"
                : dataTab(
                    new URL(window.location.href).searchParams.get("tab"),
                  ),
      );
    }
    readLocation();
    window.addEventListener("popstate", readLocation);
    window.addEventListener("hashchange", readLocation);
    return () => {
      window.removeEventListener("popstate", readLocation);
      window.removeEventListener("hashchange", readLocation);
    };
  }, [initialTab]);

  function select(tab: Tab) {
    if (active === tab) return;
    const url = new URL(window.location.href);
    if (tab === "update") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    url.hash = "";
    window.history.pushState(null, "", url);
    setActive(tab);
  }
  const datasetRunning =
    control.busy ||
    !!control.status?.jobs.some(
      (job) =>
        job.dataset !== "enrichment" &&
        ["queued", "running"].includes(job.status),
    );
  return (
    <main className="settings-page data-management">
      <PageHeader
        title="Flyers & analysis"
        description="Update nearby flyers, analyze offers and manage your stored data."
        icon="database"
      />
      <nav className="section-navigation" aria-label="Flyer workflow">
        <div
          className="offer-tabs data-tabs"
          role="tablist"
          aria-label="Data management"
        >
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              id={`data-tab-${tab.id}`}
              type="button"
              role="tab"
              data-workflow={tab.id === "update" || tab.id === "analysis"}
              aria-selected={active === tab.id}
              aria-controls={`data-panel-${tab.id}`}
              tabIndex={active === tab.id ? 0 : -1}
              onClick={() => select(tab.id)}
              onKeyDown={(event) => {
                let next: number;
                if (event.key === "ArrowRight")
                  next = (index + 1) % tabs.length;
                else if (event.key === "ArrowLeft")
                  next = (index + tabs.length - 1) % tabs.length;
                else if (event.key === "Home") next = 0;
                else if (event.key === "End") next = tabs.length - 1;
                else return;
                event.preventDefault();
                select(tabs[next].id);
                document.getElementById(`data-tab-${tabs[next].id}`)?.focus();
              }}
            >
              <Icon name={tab.icon} />
              {tab.label}
            </button>
          ))}
        </div>
      </nav>
      <div
        id="data-panel-update"
        role="tabpanel"
        aria-labelledby="data-tab-update"
        hidden={active !== "update"}
      >
        <section
          className="settings-section flyer-workflow"
          aria-label="Fetch flyers"
        >
          <FlyerRefresh
            control={control}
            browseFrom={browseTo}
            blockedByAnalysis={analysisActive}
          />
          <StatscanRefresh
            control={control}
            blockedByAnalysis={analysisActive}
          />
          <div className="actions">
            <Link className="btn" href={browseTo}>
              Browse offers
            </Link>
            <Button
              type="button"
              onClick={() => {
                select("analysis");
                document.getElementById("data-tab-analysis")?.focus();
              }}
            >
              Open offer analysis
            </Button>
          </div>
        </section>
      </div>
      <div
        id="data-panel-analysis"
        role="tabpanel"
        aria-labelledby="data-tab-analysis"
        hidden={active !== "analysis"}
      >
        <WeeklyAnalysis
          datasetRunning={datasetRunning}
          onActivityChange={setAnalysisActive}
          visible={active === "analysis"}
        />
      </div>
      <div
        id="data-panel-storage"
        role="tabpanel"
        aria-labelledby="data-tab-storage"
        hidden={active !== "storage"}
      >
        <DataPanel control={control} view="storage" />
      </div>
      <div
        id="data-panel-sources"
        role="tabpanel"
        aria-labelledby="data-tab-sources"
        hidden={active !== "sources"}
      >
        <DataPanel control={control} view="sources" />
      </div>
    </main>
  );
}
