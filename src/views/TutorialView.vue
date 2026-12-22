<script setup lang="ts">
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'

const sections = [
  {
    icon: 'grid',
    title: 'Dashboard',
    text: 'Your landing page. It shows total students and irregular standings. Admins also see open review lists. Failure hotspots, irregularity by year, Needs attention, and Tutorial groups show where to focus. Use Quick actions to open the roster, prospectus, or Academic Review.',
  },
  {
    icon: 'menu',
    title: 'Navigation & search',
    text: 'The left rail groups links under Pinned, CpE Curriculums, Academic Tracking, and Administration. Click a group name to collapse or expand it. In the collapsed rail, groups show as dividers and links show as icons. Press Ctrl/Cmd+K or use the top search bar to find pages, students, and courses. A course result opens the Prospectus matrix with that course highlighted.',
  },
  {
    icon: 'layers',
    title: 'Curriculum versions & subjects',
    text: 'Open CpE Curriculums to manage prospectus versions, such as 2019 and 2023. Each version card shows subjects and required units. Admins can set a version active or delete it. Use View prospectus to open its matrix. The Subject registry lists courses by term. Search by code or title, or filter by type. Admins can add, edit, and remove subjects there.',
  },
  {
    icon: 'book',
    title: 'Prospectus matrix',
    text: 'This is the read-only matrix inside CpE Curriculums. Subjects are grouped by year and semester. The top strip shows total subjects, units, Major (Core), Minor (GE), and Elective counts. Search by code, title, or prerequisite. Filter by type, jump by year, or switch Compact and Detailed cards. Each term shows its own totals. Cards show units, Lec/Lab hours, prerequisites, and notes. Use the Version dropdown to switch prospectuses. Click a card to see details, prerequisites, and dependent subjects.',
  },
  {
    icon: 'file',
    title: 'Import prospectus',
    text: 'Admins only. Attach a PDF or image of a prospectus. Digital PDFs use the text layer. Scans use OCR.space when connected, otherwise local Tesseract. Review and fix rows in the validation grid. Commit is blocked for duplicates, invalid rows, truncated files, mismatched term totals, or missing prerequisites. Enable Snapshot import to allow missing prerequisites. Re-importing the same year replaces that version’s subjects. It also updates required units for its students. Imports save to Realtime Database for all users.',
  },
  {
    icon: 'users',
    title: 'Student roster',
    text: 'The roster opens in By failed subject. Each column is one subject with a latest 5.00 or INC grade. Cards stack the students in that column. Use the arrows or scroll sideways to see more subjects. Admins can click Create review list in a subject header. It opens Academic Review with that subject, its version, and the shown students ready to select. Click a student card to open the diagnostic profile. Use Back to roster to return. Search by name, ID, or subject. Filter by year level and curriculum. Student list shows the full table, with standing filters. Admins can edit or remove failed subjects from a card. Removing one also cleans active review memberships. Admins can add students manually or import them. Manual add uses School Year Started, Curriculum, and Behind Subjects. Behind Subjects come from that curriculum’s matrix. Import Students uses a CSV or Excel file. The template needs Name, School Year Started, and Curriculum. Student IDs are generated and shown as Auto. Grade history needs a Student ID column plus a Grades sheet. Auto IDs cannot link to Grades rows. The template has no pre-filled grades. Previews show earned units, GPA, and standing. Blank grades can be marked In progress. Year level comes from School Year Started and the current academic year. Approved or scheduled review students show an approval badge on the matching card (admins only).',
  },
  {
    icon: 'user',
    title: 'Diagnostic profile',
    text: 'The profile opens inside Student roster. Overview lists failed and INC subjects to clear. It also shows grades, terms, regular offering, and blocked subjects. Next semester at a glance shows suggested, blocked, and unlocked subjects. It also shows the summer catch-up option. In-progress subjects are listed separately. Admins can post a final grade when it is released. Pending grades do not count as passed or failed. They also do not unlock prerequisites. Catch-up plan shows retake priority first. It also shows blocked next semester, unlocked, and blocked overall subjects. Suggested next load puts retakes first, then unlocked subjects, up to 30 units. Summer load is retakes only, up to 8 units. Review buttons open Academic Review for that subject. Students with no recorded grades show a no-grades state.',
  },
  {
    icon: 'sparkles',
    title: 'Advisor',
    text: 'Click Advisor in the top bar. There is one general conversation for all students. There is no per-student Focus selector. Academic records mode answers from local records. It covers totals, irregular counts, failed subjects, year levels, and course details. General Gemini mode uses aggregate cohort and curriculum context only. Thinking starts at Low in Academic records. It starts at Minimal in General Gemini. Replies can stream live. Use Stop to end a reply. History saves in this browser. Names and IDs stay out of AI requests. Open a student profile for personal advice.',
  },
  {
    icon: 'file',
    title: 'Academic review',
    text: 'Admins only. Create Requested or Tutorial lists here. Tutorial is for retakes. It follows the failed or INC latest grade. Tutorial can run in a regular term or Summer. Summer retakes are limited to 8 units. Requested opens a subject outside its regular term. Only students whose latest grade is 5.00 or INC can join. This applies in any year level or curriculum. A reason is required. Below quorum needs an override reason or rejection. Tutorial lists do not need quorum. Confirm students, then approve the list. Mark an approved list scheduled when ready. Reject a Draft or Approved list with a reason; it moves to Closed as Rejected. Edit list returns a list to Draft for changes. The By student tab shows failed subjects and active lists per student. Use Details to expand a student. Use Profile to open the diagnostic profile. Search covers names, IDs, course codes, and titles. Export buttons download CSV for the current view. Legacy closed Retake and Advance lists stay archived in Closed.',
  },
  {
    icon: 'chart',
    title: 'Reports',
    text: 'Reports shows failure hotspots by course. It also shows irregular counts by year level. Click Export CSV to download the cohort summary. Columns include student, curriculum, year level, and standing. They also include failed and blocked counts. Admin downloads also include review counts.',
  },
  {
    icon: 'settings',
    title: 'Settings',
    text: 'Settings is for administrators only. Faculty see Profile instead. Set the current academic year and term here. Changing the year updates every student’s year level and standing. Student records are not rewritten. Year level comes from School Year Started. Admins can also edit the year from the top-bar AY pill. Manual Add student defaults to the active curriculum version. Subject quorum applies to Requested lists. Tutorial lists do not need quorum. Theme applies on this device only. Wallpaper previews right away. Save changes applies the wallpaper for everyone.',
  },
  {
    icon: 'shield',
    title: 'Profile, About & this tutorial',
    text: 'Profile is for faculty and administrators. It manages display name, password, picture, and theme. About is for signed-in staff. It describes Syllora and its role model. This Tutorial page is a quick reference. Bookmark it for later.',
  },
]
</script>

<template>
  <div>
    <PageHeader eyebrow="Administration" title="Tutorial" subtitle="A quick guide to using Syllora for curriculum tracking and advising." />

    <section class="card intro">
      <img class="intro__logo" src="/brand/cjc-logo.png" alt="Cor Jesu College logo" />
      <div>
        <h2>Welcome to Syllora</h2>
        <p>Syllora tracks CpE student standing and curriculum versions. It also helps plan catch-up subjects. Work through the sections below to learn the workflow.</p>
      </div>
    </section>

    <div class="tutorial-grid">
      <section v-for="(section, index) in sections" :key="section.title" class="card tutorial-card">
        <header>
          <span class="tutorial-card__icon"><AppIcon :name="section.icon" :size="18" /></span>
          <span class="tutorial-card__num mono">{{ String(index + 1).padStart(2, '0') }}</span>
        </header>
        <h3>{{ section.title }}</h3>
        <p>{{ section.text }}</p>
      </section>
    </div>

    <section class="card tip">
      <AppIcon name="info" :size="18" />
      <div>
        <strong>Tip: the academic year drives everything</strong>
        <p>Change it in Settings → Academic term defaults. Admins can also use the top-bar AY pill outside Settings. The current term is a separate setting. Keep its academic year aligned when you change the year.</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.intro { display: flex; align-items: center; gap: 20px; margin-bottom: 20px; }
.intro__logo { width: 64px; height: 64px; flex: 0 0 auto; object-fit: contain; }
.intro h2 { font-size: 1.125rem; margin-bottom: 6px; }
.intro p { font-size: 0.875rem; color: var(--color-text-muted); max-width: 75ch; }
.tutorial-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; margin-bottom: 20px; }
.tutorial-card { display: flex; flex-direction: column; gap: 10px; }
.tutorial-card header { display: flex; align-items: center; justify-content: space-between; }
.tutorial-card__icon { width: 36px; height: 36px; display: grid; place-items: center; border-radius: var(--radius-md); background: var(--color-accent-soft); color: var(--color-accent-text); }
.tutorial-card__num { color: var(--color-text-subtle); font-size: 0.8125rem; }
.tutorial-card h3 { font-size: 1rem; }
.tutorial-card p { font-size: 0.8125rem; color: var(--color-text-muted); }
.tip { display: flex; align-items: flex-start; gap: 12px; }
.tip > svg { color: var(--color-accent-text); flex: 0 0 auto; }
.tip strong { font-size: 0.875rem; }
.tip p { font-size: 0.8125rem; color: var(--color-text-muted); margin-top: 4px; }
@media (max-width: 600px) { .intro { flex-direction: column; align-items: flex-start; } }
</style>
