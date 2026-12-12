import { createRouter, createWebHistory } from "vue-router";
import Splice from "@/pages/Splice.vue";
import Split from "@/pages/Split.vue";
import Merge from "@/pages/Merge.vue";
import PdfToImage from "@/pages/PdfToImage.vue";
import ExtractImages from "@/pages/ExtractImages.vue";

const router = createRouter({
  // BASE_URL is "/" normally and "/PDF-Splice/" in the GitHub Pages build,
  // so the same routes work at a domain root and under a project path.
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: "/", component: Splice },
    { path: "/split", component: Split },
    { path: "/merge", component: Merge },
    { path: "/pdf-to-image", component: PdfToImage },
    { path: "/extract-images", component: ExtractImages },
  ],
});

export default router;
