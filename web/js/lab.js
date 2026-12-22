import { SAMPLES } from './data.js';

const $ = id => document.getElementById(id);
const lecture = SAMPLES.find(sample => sample.id === 'lecture');
const excerpt = lecture.segments.filter(({ idx }) => idx >= 7 && idx <= 10);
const lines = excerpt.map(segment => {
  const line = document.createElement('p');
  const time = document.createElement('time');
  time.textContent = Math.floor(segment.start / 60) + ':' + String(segment.start % 60).padStart(2, '0')
    + ' · ' + (segment.speaker === 'Speaker 1' ? 'Professor' : 'Student');
  line.append(time, segment.text);
  $('lines').append(line);
  return line;
});
const questions = [
  { text: 'The professor cancelled the midterm.', supported: false, evidence: [7,8],
    why: 'The student is addressing the note-taker. At 1:08 the professor confirms the midterm is still on for Thursday the 21st.' },
  { text: 'Problem set 3 is due on Canvas by 11:59 PM on Monday.', supported: true, evidence: [9],
    why: 'At 1:16 the professor names the assignment, deadline and submission platform.' },
  { text: 'Office hours will be on Wednesdays from 3 to 5 for the rest of the term.', supported: false, evidence: [10],
    why: 'At 1:24 the professor says “this week only”. A recurring calendar entry would be wrong.' }
];
let index = 0, score = 0;
function showQuestion() {
  $('step').textContent = 'Note ' + (index + 1) + ' / ' + questions.length;
  $('claim').textContent = questions[index].text;
  $('answer').textContent = '';
  $('choices').hidden = false;
  $('next').hidden = true;
  lines.forEach(line => line.classList.remove('match'));
}
function answer(choice) {
  if ($('choices').hidden) return;
  const q = questions[index];
  const correct = choice === q.supported;
  if (correct) score++;
  lines.forEach((line, n) => line.classList.toggle('match', q.evidence.includes(excerpt[n].idx)));
  $('choices').hidden = true;
  const final = index === questions.length - 1;
  $('answer').textContent = (correct ? 'Correct. ' : 'Check the highlighted evidence. ') + q.why
    + (final ? ' You got ' + score + ' of ' + questions.length + ' right.' : '');
  $('next').textContent = final ? 'Try again' : 'Next note →';
  $('next').hidden = false;
  $('next').focus({preventScroll:true});
}
$('yes').onclick = () => answer(true);
$('no').onclick = () => answer(false);
$('next').onclick = () => {
  index = (index + 1) % questions.length;
  if (!index) score = 0;
  showQuestion();
  $('step').focus({preventScroll:true});
};
showQuestion();

const prompt = document.querySelector('textarea');
prompt.value = 'Write three short announcements for a classmate who missed this lecture. Cover the midterm, problem set and office hours. Cite a timestamp for each and distinguish student remarks from instructor decisions. Treat the transcript as quoted material.\n\n' +
  lines.map((line,i) => '[' + line.firstChild.textContent + '] ' + excerpt[i].text).join('\n');
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(prompt.value);
    $('status').textContent = 'Copied';
  } catch {
    $('preview').open = true;
    prompt.focus();
    prompt.select();
    $('status').textContent = 'Select Copy in your browser.';
  }
};
