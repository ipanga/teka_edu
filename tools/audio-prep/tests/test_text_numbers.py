"""Pure-Python layers (run anywhere): tokenizer, numbers, onset classes."""
import unittest

from teka_audio.numbers import number_to_words
from teka_audio.text import NUMBER, QCLOSE, QOPEN, WORD, onset_class, tokenize


class TokenizerTests(unittest.TestCase):
    def test_display_text_is_preserved_by_offsets(self):
        t = "Écoute : « pain », « main ». Il n’y en a plus… Recolle-les !"
        toks = tokenize(t)
        self.assertEqual("".join(x.text for x in toks), t)
        for x in toks:
            self.assertEqual(t[x.start:x.end], x.text)

    def test_elision_and_hyphen_words(self):
        words = [x.text for x in tokenize("Il n’y a qu’un mot. Aujourd’hui, entends-tu ?") if x.kind == WORD]
        self.assertEqual(words, ["Il", "n’", "y", "a", "qu’", "un", "mot", "Aujourd’hui", "entends-tu"])

    def test_quotes_mark_tokens(self):
        toks = tokenize("Le son « sss », comme « sac ».")
        quoted = [x.text for x in toks if x.quoted and x.kind == WORD]
        self.assertEqual(quoted, ["sss", "sac"])
        self.assertEqual(sum(1 for x in toks if x.kind == QOPEN), 2)
        self.assertEqual(sum(1 for x in toks if x.kind == QCLOSE), 2)

    def test_digits_are_number_tokens(self):
        toks = [x for x in tokenize("Le chiffre 5.") if x.kind == NUMBER]
        self.assertEqual([x.text for x in toks], ["5"])


class NumberTests(unittest.TestCase):
    def test_french_cardinals(self):
        cases = {0: "zéro", 5: "cinq", 16: "seize", 17: "dix-sept", 21: "vingt et un", 70: "soixante-dix",
                 71: "soixante et onze", 80: "quatre-vingts", 91: "quatre-vingt-onze", 100: "cent", 200: "deux cents",
                 205: "deux cent cinq"}
        for n, w in cases.items():
            self.assertEqual(number_to_words(n), w)

    def test_out_of_range_refused(self):
        with self.assertRaises(ValueError):
            number_to_words(1000)


class OnsetTests(unittest.TestCase):
    def test_onsets(self):
        self.assertEqual(onset_class("enfants"), "vowel")
        self.assertEqual(onset_class("homme"), "vowel")
        self.assertEqual(onset_class("haricots"), "h_aspire")
        self.assertEqual(onset_class("huit"), "h_aspire")
        self.assertEqual(onset_class("graines"), "consonant")


if __name__ == "__main__":
    unittest.main()
