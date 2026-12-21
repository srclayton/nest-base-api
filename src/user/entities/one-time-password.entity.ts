import {
  PrimaryGeneratedColumn,
  Unique,
  Column,
  Entity,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from './user.entity';
@Entity()
export class OneTimePassword {
  constructor(password: string) {
    this.password = password;
  }
  @PrimaryGeneratedColumn('uuid')
  @Unique(['id'])
  readonly id: string;
  //-------------------------------------------------------------------
  @ManyToOne(() => User, (user) => user.temporaryPassword)
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'varchar', length: 60, nullable: false })
  readonly password: string;
  //-------------------------------------------------------------------
  @Column({ type: 'boolean', default: true, nullable: false })
  readonly isActive: boolean;
  //-------------------------------------------------------------------
  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  readonly createdAt: Date;
  //-------------------------------------------------------------------

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  readonly updatedAt: Date;
  //-------------------------------------------------------------------

  @Column({ type: 'timestamp', nullable: true })
  readonly deletedAt: Date;
  //-------------------------------------------------------------------

  @Column({ type: 'timestamp', nullable: false })
  readonly expiresAt: Date;
  //-------------------------------------------------------------------
}
