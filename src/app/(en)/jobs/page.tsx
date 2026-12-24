import ToolPage from "@/components/ToolPage";
import JobsTable, { type JobsData, type OrgsData } from "@/components/JobsTable";
import data from "@/data/public-jobs.json";
import { pageMeta } from "@/lib/seo";
import orgs from "@/data/public-jobs-orgs.json";

export const metadata = {
  ...pageMeta({
    lang: "en",
    path: "jobs",
    title: "Cyprus Public Sector Jobs — Live Vacancies | Mouxti",
    description:
      "Every open public-sector vacancy in Cyprus in one place: the civil service (ΕΔΥ), semi-government organisations, the public universities and research institutes, the five district organisations and all 20 municipalities — filterable by district.",
  }),
  robots: { index: false, follow: false },
};

export default function PublicJobsEN() {
  const sourceCount = ((data as any).sources ?? []).length;
  return (
    <ToolPage
      lang="en"
      tool="jobs"
      title="Cyprus Public Sector Jobs"
      updatedAt={(data as any).updatedAt ?? (data as any).fetchedAt}
      source={{ label: `${sourceCount} official sources` }}
      wide
      details={<p>
        Every open public-sector vacancy in Cyprus, gathered from {sourceCount} official sources:
        the civil service competitions published by the ΕΔΥ, the semi-government
        organisations (Cyta, ΑΗΚ, Αρχή Λιμένων, ΟΚΥπΥ, ΟΑΥ, the regulators), the
        public universities, the research institutes (Ινστιτούτο Νευρολογίας και
        Γενετικής, The Cyprus Institute, CYENS), the five district organisations and
        all 20 municipalities. Filter by district to see only what is open near you.
        Closing dates are read from the official notices themselves. Last refreshed{" "}
        {new Date(data.fetchedAt).toLocaleDateString("en-GB", {
          day: "numeric", month: "long", year: "numeric",
        })}.
      </p>}
    >
      <JobsTable data={data as unknown as JobsData} orgs={orgs as unknown as OrgsData} lang="en" />

      <p className="text-sm text-gray-600 dark:text-gray-400 mt-8">
        The legally binding source is always the Επίσημη Εφημερίδα της Δημοκρατίας,
        published most Fridays. Always check the official notice before applying.
      </p>

      
    </ToolPage>
  );
}
