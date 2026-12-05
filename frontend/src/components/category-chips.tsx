import Link from "next/link";
import { categoryLabel } from "@/lib/categories";

// A market's categories as quiet labels; linked ones open that topic's list.
export function CategoryChips({ categories, linked = false }: { categories: string[]; linked?: boolean }) {
  if (categories.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] font-medium text-muted-foreground" aria-label="Categories">
      {categories.map((slug) => (
        <li key={slug}>
          {linked ? (
            <Link href={`/markets?category=${slug}`} className="link">
              {categoryLabel(slug)}
            </Link>
          ) : (
            categoryLabel(slug)
          )}
        </li>
      ))}
    </ul>
  );
}
