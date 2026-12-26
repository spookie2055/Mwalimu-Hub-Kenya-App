export interface EducationalGuideArticle {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  featuredImageUrl: string;
  category: string;
  authorName: string;
  authorRole: string;
  relatedCategorySlugs: string[];
  relatedProductIds: string[];
  seoTitle: string;
  seoDescription: string;
  status: 'draft' | 'published';
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const GUIDE_TOPIC_CATEGORIES = [
  'CBC Schemes of Work',
  'CBC Lesson Planning',
  'Assessment & Exams',
  'Digital Teaching Resources',
  'Responsible AI in Education',
  'School Management',
] as const;
