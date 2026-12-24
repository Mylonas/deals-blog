import ToolPage from "@/components/ToolPage";
import JobsTable, { type JobsData, type OrgsData } from "@/components/JobsTable";
import data from "@/data/public-jobs.json";
import { pageMeta } from "@/lib/seo";
import orgs from "@/data/public-jobs-orgs.json";

export const metadata = {
  ...pageMeta({
    lang: "ru",
    path: "jobs",
    title: "Вакансии госсектора Кипра — актуальный список | Mouxti",
    description:
      "Все открытые вакансии государственного сектора Кипра в одном месте: госслужба (ΕΔΥ), полугосударственные организации, государственные университеты и научные центры, пять районных организаций самоуправления и все 20 муниципалитетов — с фильтром по району.",
  }),
  robots: { index: false, follow: false },
};

export default function PublicJobsRu() {
  const sourceCount = ((data as any).sources ?? []).length;
  return (
    <ToolPage
      lang="ru"
      tool="jobs"
      title="Вакансии госсектора Кипра"
      updatedAt={(data as any).updatedAt ?? (data as any).fetchedAt}
      source={{ label: `${sourceCount} официальных источников` }}
      wide
      details={<p>
        Все открытые вакансии государственного сектора Кипра из {sourceCount} официальных
        источников: конкурсы госслужбы (ΕΔΥ), полугосударственные организации
        (Cyta, ΑΗΚ, Управление портов, ΟΚΥπΥ, ΟΑΥ, регулирующие органы),
        государственные университеты, научные центры (Институт неврологии и
        генетики, Институт Кипра, CYENS), пять районных организаций самоуправления
        и все 20 муниципалитетов. Фильтруйте по району, чтобы видеть только то, что
        открыто рядом с вами. Сроки подачи заявок считываются из самих объявлений.
        Последнее обновление{" "}
        {new Date(data.fetchedAt).toLocaleDateString("ru-RU", {
          day: "numeric", month: "long", year: "numeric",
        })}.
      </p>}
    >
      <JobsTable data={data as unknown as JobsData} orgs={orgs as unknown as OrgsData} lang="ru" />

      <p className="text-sm text-gray-600 dark:text-gray-400 mt-8">
        Юридически обязательным источником остаётся Официальная газета Республики
        (Επίσημη Εφημερίδα της Δημοκρατίας), выходящая по пятницам. Перед подачей
        заявки всегда проверяйте официальное объявление.
      </p>

      
    </ToolPage>
  );
}
