import ToolPage from "@/components/ToolPage";
import JobsTable, { type JobsData } from "@/components/JobsTable";
import data from "@/data/public-jobs.json";

export const metadata = {
  robots: { index: false, follow: false },
  title: "Вакансии госсектора Кипра — актуальный список",
  description:
    "Все открытые вакансии государственного сектора Кипра в одном месте: госслужба (ΕΔΥ), полугосударственные организации, государственные университеты и научные центры, пять районных организаций самоуправления и все 20 муниципалитетов — с фильтром по району.",
};

export default function PublicJobsRu() {
  return (
    <ToolPage
      lang="ru"
      tool="jobs"
      title="Вакансии госсектора Кипра"
      updatedAt={(data as any).updatedAt ?? (data as any).fetchedAt}
      source={{ label: "62 официальных источника" }}
      wide
      details={<p>
        Все открытые вакансии государственного сектора Кипра из 62 официальных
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
      <JobsTable data={data as unknown as JobsData} lang="ru" />

      <p className="text-sm text-gray-600 dark:text-gray-400 mt-8">
        Юридически обязательным источником остаётся Официальная газета Республики
        (Επίσημη Εφημερίδα της Δημοκρατίας), выходящая по пятницам. Перед подачей
        заявки всегда проверяйте официальное объявление.
      </p>

      
    </ToolPage>
  );
}
