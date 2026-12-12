const query = new URLSearchParams(location.search);
const list = document.querySelector('#ids');
const status = document.querySelector('#status');

for (const key of ['elg_rid', 'elg_pid', 'utm_campaign', 'elg_cid']) {
  const term = document.createElement('dt');
  const value = document.createElement('dd');
  term.textContent = key;
  value.textContent = query.get(key) ?? 'none';
  list.append(term, value);
}

document.querySelector('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const res = await fetch('/api/demo-request', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: form.get('name'),
      email: form.get('email'),
      clickId: query.get('elg_cid'),
    }),
  });
  const data = await res.json();
  if (!res.ok) status.textContent = data.error;
  else {
    const { source, id } = data.opportunity;
    status.textContent = source
      ? `Sample opportunity ${id} created in memory, credited to ${source.member} (${source.postId}).`
      : `Sample opportunity ${id} created in memory, not attributed to a post.`;
  }
});
