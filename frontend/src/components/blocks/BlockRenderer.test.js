// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/en.json'
import BlockRenderer from './BlockRenderer.vue'

const quizBlock = {
  order: 3,
  type: 'quiz',
  body: {
    question: 'Which is the first pillar?',
    options: ['Prayer', 'Zakat', 'Fasting', 'Hajj'],
    explanation: 'Shahada comes first.',
  },
}

function emptyQuiz() {
  return { answers: {}, pending: {}, errors: {} }
}

function mountQuiz(quiz = emptyQuiz(), canAnswer = true) {
  return mount(BlockRenderer, {
    props: { blocks: [quizBlock], quiz, canAnswer },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
    },
  })
}

describe('BlockRenderer quiz', () => {
  it('emits the chosen option and does not reveal the answer before the server replies', async () => {
    const wrapper = mountQuiz()
    const options = wrapper.findAll('button')

    expect(options).toHaveLength(4)
    expect(wrapper.text()).not.toContain('Correct')
    expect(wrapper.find('[role="status"]').text()).toBe('')

    await options[1].trigger('click')

    expect(wrapper.emitted('quiz-answer')).toEqual([[{ blockOrder: 3, selectedIndex: 1 }]])
  })

  it('shows right or wrong from the server result, not from the block body', async () => {
    const quiz = emptyQuiz()
    quiz.answers[3] = { selected_index: 0, is_correct: false, correct_index: 2 }
    const wrapper = mountQuiz(quiz)
    const options = wrapper.findAll('button')

    expect(options[0].classes()).toContain('border-red-400')
    expect(options[2].classes()).toContain('border-emerald-500')
    expect(wrapper.find('[role="status"]').text()).toContain('Not quite')
    expect(wrapper.text()).toContain('Shahada comes first.')
  })

  it('announces a correct answer through the live region', () => {
    const quiz = emptyQuiz()
    quiz.answers[3] = { selected_index: 2, is_correct: true, correct_index: 2 }
    const wrapper = mountQuiz(quiz)
    const status = wrapper.find('[role="status"]')

    expect(status.attributes('aria-live')).toBe('polite')
    expect(status.text()).toContain('Correct')
  })

  it('locks every option once an answer is recorded', async () => {
    const quiz = emptyQuiz()
    quiz.answers[3] = { selected_index: 2, is_correct: true, correct_index: 2 }
    const wrapper = mountQuiz(quiz)

    for (const option of wrapper.findAll('button')) {
      expect(option.attributes('disabled')).toBeDefined()
    }
    await wrapper.findAll('button')[0].trigger('click')
    expect(wrapper.emitted('quiz-answer')).toBeUndefined()
  })

  it('shows a saving message and blocks a second click while the answer is in flight', async () => {
    const quiz = emptyQuiz()
    quiz.pending[3] = true
    const wrapper = mountQuiz(quiz)

    expect(wrapper.find('[role="status"]').text()).toContain('Saving your answer')
    expect(wrapper.findAll('button')[0].attributes('disabled')).toBeDefined()
  })

  it('shows a save error and re-enables the options so the learner can retry', () => {
    const quiz = emptyQuiz()
    quiz.errors[3] = true
    const wrapper = mountQuiz(quiz)

    expect(wrapper.find('[role="status"]').text()).toContain('Could not save your answer')
    expect(wrapper.findAll('button')[0].attributes('disabled')).toBeUndefined()
  })

  it('asks signed-out visitors to log in and does not emit an answer', async () => {
    const wrapper = mountQuiz(emptyQuiz(), false)

    expect(wrapper.find('[role="status"]').text()).toContain('Log in to check your answer.')
    await wrapper.findAll('button')[0].trigger('click')
    expect(wrapper.emitted('quiz-answer')).toBeUndefined()
  })
})
