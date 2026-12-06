create policy "requesters and platform admins delete pending requests"
  on public.group_requests
  for delete
  to authenticated
  using (
    status = 'pending'
    and (requester_id = auth.uid() or public.is_platform_admin())
  );
