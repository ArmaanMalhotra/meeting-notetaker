import NotepadCore
import SwiftUI

struct OnboardingView: View {
    @EnvironmentObject var model: AppModel
    let onDone: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("Your meeting notepad").font(.largeTitle.bold()).padding(.top, 40)
                feature("record.circle", "Record", "Tap Record when a conversation starts. It keeps going with the screen locked.")
                feature("pencil.line", "Jot rough notes", "Type a few words while you listen — the transcript catches the rest.")
                feature("sparkles", "Enhance", "AI turns your notes + the transcript into clean notes. Your words stay dark; AI additions are grey and link to the exact moment in the audio.")
                feature("lock.shield", "Private by default", "Audio, transcripts and notes stay on this iPhone. Nothing is sent anywhere unless you add your own Claude or Deepgram key and say yes.")
                feature("person.2.wave.2", "Ask before recording", "Recording people without consent is illegal in many places. A quick “I'm taking AI notes — OK?” does it.")

                VStack(alignment: .leading, spacing: 8) {
                    Text("Optional: about you").font(.headline)
                    Text("Helps the AI decide what matters to you.").font(.footnote).foregroundColor(.secondary)
                    TextField("Your role (e.g. Student, Founder)", text: $model.profileRole).textFieldStyle(.roundedBorder)
                    TextField("Company or school", text: $model.profileCompany).textFieldStyle(.roundedBorder)
                }

                Button(action: onDone) {
                    Text("Get started").font(.headline).frame(maxWidth: .infinity).padding()
                        .background(RoundedRectangle(cornerRadius: 14).fill(Color.accentColor))
                        .foregroundColor(.white)
                }
                .buttonStyle(.plain)
                .padding(.bottom, 30)
            }
            .padding(.horizontal, 24)
        }
    }

    private func feature(_ icon: String, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon).font(.title2).foregroundColor(.accentColor).frame(width: 32)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(text).foregroundColor(.secondary)
            }
        }
    }
}
