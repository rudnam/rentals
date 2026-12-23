package com.rudnam.rentals.core.data

import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

@Module
@InstallIn(SingletonComponent::class)
internal interface DataModule {
    @Binds
    fun authRepository(impl: ServerAuthRepository): AuthRepository

    @Binds
    fun userRepository(impl: ServerUserRepository): UserRepository

    @Binds
    fun updateRepository(impl: ServerUpdateRepository): UpdateRepository

    @Binds
    fun notesRepository(impl: OfflineFirstNotesRepository): NotesRepository

    @Binds
    fun outboxScheduler(impl: WorkManagerOutboxScheduler): OutboxScheduler
}
