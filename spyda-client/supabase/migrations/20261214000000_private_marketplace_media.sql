-- Existing image paths remain in place. Only the preview renderer may read
-- arbitrary covers. Authenticated buyers get the original of their listing.
begin;
update storage.buckets set public = false where id in ('template-images','template-files');
drop policy if exists "template_images_public_read" on storage.objects;
drop policy if exists "template_images_unlocked_read" on storage.objects;
create policy "template_images_unlocked_read" on storage.objects for select to authenticated
using (bucket_id = 'template-images' and (
  (storage.foldername(name))[1] = auth.uid()::text or exists (
    select 1 from public.marketplace_templates t
    where t.image_path = storage.objects.name
      and t.owner_id::text = (storage.foldername(storage.objects.name))[1]
      and t.kind = 'flyer' and not coalesce(t.editable, false)
      and (t.price = 0 or exists (
        select 1 from public.template_purchases p
        where p.template_id=t.id and p.buyer_id=auth.uid()
      ))
  )
));
drop policy if exists "template_files_unlocked_read" on storage.objects;
create policy "template_files_unlocked_read" on storage.objects for select to authenticated
using (bucket_id = 'template-files' and (
  (storage.foldername(name))[1] = auth.uid()::text or exists (
    select 1 from public.marketplace_templates t
    where t.file_path = storage.objects.name
      and t.owner_id::text = (storage.foldername(storage.objects.name))[1]
      and (t.price = 0 or exists (
        select 1 from public.template_purchases p
        where p.template_id=t.id and p.buyer_id=auth.uid()
      ))
  )
));
-- Stop advertising legacy public URLs, including from older clients.
create or replace function public.marketplace_preview_url() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.image_url := '/api/template-preview?id=' || new.id::text;
  return new;
end;
$$;
drop trigger if exists marketplace_preview_url on public.marketplace_templates;
create trigger marketplace_preview_url before insert or update of image_url
  on public.marketplace_templates for each row execute function public.marketplace_preview_url();
update public.marketplace_templates set image_url = '/api/template-preview?id=' || id::text
  where image_path is not null and image_url is distinct from '/api/template-preview?id=' || id::text;
commit;
