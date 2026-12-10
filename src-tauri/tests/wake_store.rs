//! RF-55: the person's "Hey Nexus" clips in the encrypted store keep only the newest 300 of each label, and
//! "Forget my voice" leaves nothing.

mod common;

use nexus_lib::ports::wake::{CAP, Counts, Label, Source, WakeExamples};

#[test]
fn the_store_keeps_the_newest_300_clips_per_label_and_forgets_them_all() {
    let store = common::temp_store();
    for i in 0..CAP + 5 {
        store
            .add(Label::Pos, Source::Use, &[i as i16, 1, 2])
            .unwrap();
    }
    store.add(Label::Room, Source::Training, &[7; 4]).unwrap();
    let all = store.all().unwrap();
    let positives: Vec<_> = all.iter().filter(|(l, _)| *l == Label::Pos).collect();
    assert_eq!(positives.len(), CAP);
    assert_eq!(positives[0].1, vec![5, 1, 2], "the oldest five went");
    assert_eq!(
        store.counts(&[Source::Training]).unwrap(),
        Counts {
            pos: 0,
            neg: 0,
            room: 1
        }
    );

    store.save_verifier(&[1, 2, 3], 301).unwrap();
    assert_eq!(store.verifier().unwrap(), Some(vec![1, 2, 3]));
    store.forget().unwrap();
    assert!(store.all().unwrap().is_empty());
    assert_eq!(store.verifier().unwrap(), None);
}
