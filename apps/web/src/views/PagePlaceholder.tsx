import type { ReactNode } from 'react';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@/components/ui';

export interface PagePlaceholderProps {
  screenCode: string;
  title: string;
  description: string;
  icon?: ReactNode;
}

export function PagePlaceholder({ screenCode, title, description, icon }: PagePlaceholderProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Badge variant="accent">{screenCode}</Badge>
            <CardTitle>{title}</CardTitle>
          </div>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <EmptyState
          icon={icon}
          title={`Modul ${title} siap diintegrasikan`}
          description="Halaman ini merupakan stub Milestone 4 yang siap diisi implementasi lengkap pada tahap berikutnya."
        />
      </CardContent>
    </Card>
  );
}

export default PagePlaceholder;
