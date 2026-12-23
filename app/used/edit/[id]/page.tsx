'use client';

import { useParams } from 'next/navigation';
import UsedForm from '@/components/UsedForm';

export default function EditUsedPage() {
  const { id } = useParams<{ id: string }>();
  return <UsedForm editId={id} />;
}
